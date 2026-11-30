import { z } from 'zod'
import { compileDevelopmentNative } from './development-native'
import { canonicalHash } from '../assessment-runtime/canonical'

const text = z.string().min(1)
const ids = z.array(text).length(8)
const tokens = z.array(z.number().int().min(0).max(2)).length(6).refine(a => a.reduce((sum, n) => sum + n, 0) <= 4)
const card = z.object({ cardId: text, title: text, text })
const material = z.object({ caseId: text, instructions: text, cards: z.array(card).length(3), standardFeedback: text,
  restudyCards: z.array(z.tuple([text, text, text])).length(6), itemIds: ids,
  allocation: z.object({ tokenCount: z.literal(4), tokenSeconds: z.literal(60), perCardMaximumTokens: z.literal(2),
    cardCount: z.literal(6), assignedAllocation: z.tuple([z.literal(1), z.literal(0), z.literal(1), z.literal(0), z.literal(1), z.literal(1)]) }) })
const itemSchema = z.object({ itemId: text, moduleId: text, type: z.literal('CONSTRUCTED_RESPONSE'),
  stage: z.enum(['BASELINE', 'NEAR', 'FAR', 'DELAYED']), stem: text, stimulus: text, maxCharacters: z.number().int().positive().max(2000),
  recommendedCharacters: text, targetSeconds: z.number().int().positive(), feedback: z.object({ exemplar: text }) })
const lessonModule = z.object({ moduleId: z.enum(['C-L01', 'C-L02']), title: text, itemIds: ids, materials: material })
const condition = z.enum(['SELF', 'ASSIGNED'])
const frozenSlot = z.object({ caseId: text, condition, contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  enrollmentId: text, attemptId: text, attemptEpoch: z.number().int().positive() }).strict()
export const developmentAssignment = z.discriminatedUnion('wave', [
  frozenSlot.extend({ wave: z.literal('T1') }).strict(),
  frozenSlot.extend({ wave: z.literal('T2'), t1Start: frozenSlot.extend({ wave: z.literal('T1'), startedAt: z.iso.datetime({ offset: true }),
    endedAt: z.iso.datetime({ offset: true }).nullable().optional() }).strict() }).strict(),
])
export type DevelopmentLessonAssignment = z.infer<typeof developmentAssignment>
type Assignment = DevelopmentLessonAssignment
export const developmentReceipt = z.discriminatedUnion('action', [
  z.object({ stepId: text, action: z.enum(['CONFIRMED', 'SKIPPED']) }).strict(),
  z.object({ stepId: text, action: z.literal('TECHNICAL_FAILURE'), eventRef: z.uuid() }).strict(),
  z.object({ stepId: text, action: z.literal('CONFIRM_PLAN'), allocation: tokens.optional(), confirmUnused: z.boolean().optional() }).strict(),
  z.object({ stepId: text, action: z.literal('SKIP_RESTUDY') }).strict(),
])
export type DevelopmentLessonReceipt = z.infer<typeof developmentReceipt>
type OpenTask = Pick<z.infer<typeof itemSchema>, 'itemId' | 'type' | 'stem' | 'stimulus' | 'maxCharacters' | 'recommendedCharacters' | 'targetSeconds'>
type Card = z.infer<typeof card>
type Step = DevelopmentLessonStep
export type DevelopmentLessonStep = { stepId: string } & (
  { kind: 'INSTRUCTION' | 'STANDARD_FEEDBACK'; text: string } |
  { kind: 'TASK'; task: OpenTask } |
  { kind: 'MATERIAL'; current: Card; revisitable: Card[] } |
  { kind: 'EXEMPLARS'; examples: { itemId: string; text: string }[] } |
  { kind: 'RESTUDY_PLAN'; condition: Assignment['condition']; cards: { cardId: string; title: string }[];
    tokenCount: number; perCardMaximumTokens: number; secondsPerToken: number; assigned?: number[] } |
  { kind: 'RESTUDY_CARD'; card: Card; plannedSeconds: number }
)

export function restudyFacts(allocation: number[], activeVisibleMs: number[]) {
  const allocated = tokens.parse(allocation)
  const visible = z.array(z.number().int().nonnegative()).length(6).parse(activeVisibleMs)
  if (visible.some((ms, i) => ms > 0 && !allocated[i])) throw new Error('Telemetry references unallocated card')
  const allocatedTokens = allocated.reduce((sum, n) => sum + n, 0)
  return { allocatedTokens, plannedSeconds: 60 * allocatedTokens, loggedActiveSeconds: visible.reduce((sum, ms) => sum + ms, 0) / 1000,
    speedScore: null, timeEfficiencyScore: null }
}

export function compileDevelopmentLesson(value: unknown, rawItems: unknown[], bankHash: string) {
  const module = lessonModule.parse(value), m = module.materials, caseId = module.moduleId
  const items = rawItems.map(i => itemSchema.parse(i))
  const expected = ['BASELINE', 'NEAR', 'FAR', 'DELAYED'].flatMap(stage => [1, 2].map(i => caseId + '-' + stage + '-0' + i))
  if (caseId !== m.caseId || [module.itemIds, m.itemIds, items.map(i => i.itemId)].some(a => a.join() !== expected.join()) ||
      items.some(i => i.moduleId !== caseId || !i.itemId.startsWith(caseId + '-' + i.stage + '-')) ||
      m.cards.some((c, i) => c.cardId !== caseId + '-M' + (i + 1)) || m.restudyCards.some((c, i) => c[0] !== 'R' + (i + 1))) {
    throw new Error('Invalid development lesson membership or order')
  }
  const reviewCards = m.restudyCards.map(([cardId, title, text]) => ({ cardId, title, text }))
  const contentHash = canonicalHash({ caseId, bankHash, materials: m, items })
  // PR2 supplies a frozen assignment and confirmed, server-held receipts from this attempt.
  // Draft edits, page refreshes and technical failures never advance this prefix.
  function currentStage(assigned: Assignment, history: readonly DevelopmentLessonReceipt[]): Step | null {
    const a = developmentAssignment.parse(assigned)
    if (a.caseId !== caseId || a.contentHash !== contentHash) throw new Error('Development lesson not assigned')
    if (a.wave === 'T2' && (a.t1Start.caseId !== a.caseId || a.t1Start.condition !== a.condition ||
        a.t1Start.enrollmentId !== a.enrollmentId || a.t1Start.contentHash !== a.contentHash || a.t1Start.attemptId === a.attemptId)) {
      throw new Error('No matching T1 start for this lesson')
    }
    const identity = canonicalHash(a)
    const id = (local: string) => identity + '-' + local
    const tasks = (phase: z.infer<typeof itemSchema>['stage']): Step[] => items.filter(i => i.stage === phase).map(
      ({ itemId, type, stem, stimulus, maxCharacters, recommendedCharacters, targetSeconds }) => ({
        stepId: id(itemId), kind: 'TASK', task: { itemId, type, stem, stimulus, maxCharacters, recommendedCharacters, targetSeconds },
      }))
    const exemplars = (phase: 'BASELINE' | 'NEAR'): Step => ({ stepId: id(phase + '_EXEMPLARS'), kind: 'EXEMPLARS',
      examples: items.filter(i => i.stage === phase).map(i => ({ itemId: i.itemId, text: i.feedback.exemplar })) })
    const config = m.allocation
    const steps: Step[] = a.wave === 'T2' ? tasks('DELAYED') : [
      { stepId: id('INSTRUCTION'), kind: 'INSTRUCTION', text: m.instructions }, ...tasks('BASELINE'),
      ...m.cards.map((current, i): Step => ({ stepId: id(current.cardId), kind: 'MATERIAL', current, revisitable: m.cards.slice(0, i) })),
      ...tasks('NEAR'), { stepId: id('STANDARD_FEEDBACK'), kind: 'STANDARD_FEEDBACK', text: m.standardFeedback },
      exemplars('BASELINE'), exemplars('NEAR'), { stepId: id('RESTUDY_PLAN'), kind: 'RESTUDY_PLAN', condition: a.condition,
        cards: reviewCards.map(({ cardId, title }) => ({ cardId, title })), tokenCount: config.tokenCount,
        perCardMaximumTokens: config.perCardMaximumTokens, secondsPerToken: config.tokenSeconds,
        ...(a.condition === 'ASSIGNED' ? { assigned: config.assignedAllocation } : {}) }, ...tasks('FAR'),
    ]
    for (const [i, record] of history.entries()) {
      const event = developmentReceipt.parse(record), step = steps[i]
      if (!step || step.stepId !== event.stepId) throw new Error('Stage is locked or belongs to another assignment')
      if (step.kind !== 'RESTUDY_PLAN') {
        if (step.kind === 'TASK' && event.action === 'TECHNICAL_FAILURE') continue
        if (event.action !== 'CONFIRMED' && event.action !== 'SKIPPED') throw new Error('Unexpected lesson confirmation')
        continue
      }
      if (event.action === 'SKIP_RESTUDY' && a.condition === 'ASSIGNED') continue
      if (event.action !== 'CONFIRM_PLAN') throw new Error('A review plan needs explicit confirmation')
      const amounts = a.condition === 'SELF' ? event.allocation : config.assignedAllocation
      if (!amounts || (a.condition === 'ASSIGNED' && event.allocation !== undefined)) throw new Error('Invalid allocation for condition')
      if (a.condition === 'SELF' && amounts.reduce((sum, n) => sum + n, 0) < config.tokenCount && !event.confirmUnused) {
        throw new Error('Confirm unused tokens before starting review')
      }
      const delivery = amounts.flatMap((count, j): Step[] => count ? [{ stepId: id('RESTUDY-' + reviewCards[j].cardId), kind: 'RESTUDY_CARD',
        card: reviewCards[j], plannedSeconds: count * config.tokenSeconds }] : [])
      steps.splice(i + 1, 0, ...delivery)
    }
    return structuredClone(steps[history.length] ?? null)
  }
  const native = compileDevelopmentNative(module, items, m.cards.map(c=>c.cardId), contentHash, currentStage)
  return { caseId, contentHash, currentStage, native }
}
