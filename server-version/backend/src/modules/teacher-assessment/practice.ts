import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { TeacherScenario } from './release.manifest'

const text = z.string().min(1)
const id = text.regex(/^[A-Za-z0-9_-]+$/)
const option = z.object({ optionId: id, text })
const confidence = z.tuple([z.literal(25), z.literal(50), z.literal(75), z.literal(95)])
const base = z.object({ practiceId: id, stem: text, feedback: text })
const choice = base.extend({ type: z.literal('SINGLE_CHOICE'), options: z.array(option).min(2), key: id })
const input = z.object({ stageId: id, prompt: text, maxLength: z.number().int().positive().max(2000) })
const shared = z.object({ schemaVersion: text, scorePolicy: z.literal('EXCLUDE_ALL_PRACTICE_FROM_MAIN'), items: z.array(z.discriminatedUnion('type', [
  choice, base.extend({ type: z.literal('CONFIDENCE'), options: confidence }),
  base.extend({ type: z.literal('FREE_TEXT'), maxLength: z.number().int().positive().max(2000) }),
  base.extend({ type: z.literal('STORYBOARD'), frames: z.array(z.object({ frameId: id, text })).length(2) }),
  base.extend({ type: z.literal('STAGED_CONFIRMATION'), stages: z.tuple([
    input.extend({ stageId: z.literal('INITIAL') }), z.object({ stageId: z.literal('FEEDBACK'), text }), input.extend({ stageId: z.literal('REVISION') }),
  ]) }),
])) })
const specific = z.object({ itemId: id, type: z.enum(['SINGLE_CHOICE', 'SJT_SINGLE']), stem: text, feedback: text,
  options: z.array(option).length(4), confidenceValues: confidence.optional() })
export type PracticeInteraction = 'SINGLE_CHOICE' | 'SJT_SINGLE' | 'CONFIDENCE' | 'FREE_TEXT' | 'STORYBOARD' | 'STAGED_CONFIRMATION'
type Page = { kind: 'CHOICE'; stem: string; options: z.infer<typeof option>[] } | { kind: 'CONFIDENCE'; stem: string; options: number[] } |
  { kind: 'TEXT'; stem: string; maxLength: number } | { kind: 'STORYBOARD'; stem: string; frames: { frameId: string; text: string }[] } |
  { kind: 'INSTRUCTION' | 'FEEDBACK'; text: string }
type Exercise = { practiceId: string; pages: Page[]; feedback: string }

// The B release specifies its introductory exercise in section 4.3 of the separately hash-pinned specification.
function bExercises(doc: string, typing: Extract<Page, {kind: 'TEXT'}>, saved: string): Exercise[] {
  const section = doc.split('### 4.3 ')[1]?.split(/\n#/)[0]
  const fields = section && /固定练习内容：“(.+?)”选项A“(.+?)”、B“(.+?)”。练习后显示：“(.+?)”再演示(\d+)字以内开放回答/.exec(section)
  if (!fields || Number(fields[5]) !== 100) throw new Error('Missing B release exercise')
  return [{ practiceId: 'B-P-SINGLE', pages: [{ kind: 'CHOICE', stem: fields[1], options: [{ optionId: 'A', text: fields[2] }, { optionId: 'B', text: fields[3] }] }], feedback: fields[4] },
    { practiceId: 'B-P-TEXT', pages: [{ ...typing, maxLength: Number(fields[5]) }], feedback: saved }]
}

export function compilePractice(scenario: TeacherScenario, sharedFile: unknown, local: unknown, bankHash: string) {
  const catalog = new Map<PracticeInteraction, Exercise>()
  for (const p of shared.parse(sharedFile).items) {
    let pages: Page[]
    switch (p.type) {
      case 'SINGLE_CHOICE':
        if (!p.options.some(o => o.optionId === p.key)) throw new Error('Invalid shared practice key')
        pages = [{ kind: 'CHOICE', stem: p.stem, options: p.options }]; break
      case 'CONFIDENCE': pages = [{ kind: 'CONFIDENCE', stem: p.stem, options: p.options }]; break
      case 'FREE_TEXT': pages = [{ kind: 'TEXT', stem: p.stem, maxLength: p.maxLength }]; break
      case 'STORYBOARD': pages = [{ kind: 'STORYBOARD', stem: p.stem, frames: p.frames }]; break
      case 'STAGED_CONFIRMATION': {
        const [draft, message, revision] = p.stages
        pages = [{ kind: 'INSTRUCTION', text: p.stem }, { kind: 'TEXT', stem: draft.prompt, maxLength: draft.maxLength },
          { kind: 'INSTRUCTION', text: message.text }, { kind: 'TEXT', stem: revision.prompt, maxLength: revision.maxLength }]; break
      }
    }
    if (catalog.has(p.type)) throw new Error('Duplicate shared practice')
    catalog.set(p.type, { practiceId: p.practiceId, pages, feedback: p.feedback })
  }
  if (catalog.size !== 5) throw new Error('Incomplete shared practice')
  if (scenario === 'A') {
    const practices = z.array(specific).length(2).parse(local)
    if (practices[0].type !== 'SINGLE_CHOICE' || !practices[0].confidenceValues || practices[1].type !== 'SJT_SINGLE') throw new Error('Invalid A exercises')
    for (const p of practices) {
      const exercise: Exercise = { practiceId: p.itemId, pages: [{ kind: 'CHOICE', stem: p.stem, options: p.options }], feedback: p.feedback }
      if (p.confidenceValues) {
        const sharedConfidence = catalog.get('CONFIDENCE')!.pages[0]
        if (sharedConfidence.kind !== 'CONFIDENCE') throw new Error('Missing confidence practice')
        exercise.pages.push({ kind: 'CONFIDENCE', stem: sharedConfidence.stem, options: p.confidenceValues })
        catalog.set('CONFIDENCE', exercise)
      }
      catalog.set(p.type, exercise)
    }
  } else if (scenario === 'B') {
    const typing = catalog.get('FREE_TEXT')!, page = typing.pages[0]
    if (page.kind !== 'TEXT') throw new Error('Missing text practice')
    const [select, write] = bExercises(text.parse(local), page, typing.feedback)
    catalog.set('SINGLE_CHOICE', select); catalog.set('FREE_TEXT', write)
  }
  if (!catalog.has('SJT_SINGLE')) catalog.set('SJT_SINGLE', catalog.get('SINGLE_CHOICE')!)
  const contentHash = canonicalHash({ scenario, bankHash, exercises: Array.from(catalog.entries()) })
  const session = z.object({ attemptId: text, attemptEpoch: z.number().int().positive(), formalStarted: z.boolean() }).strict()
  type Session = z.infer<typeof session>
  const identity = (ctx: Session, ex: Exercise) => canonicalHash({ attemptId: ctx.attemptId, attemptEpoch: ctx.attemptEpoch, contentHash, practiceId: ex.practiceId })
  const receipt = (ctx: Session, ex: Exercise) => canonicalHash({ practice: identity(ctx, ex), complete: true })
  function nextPractice(interactions: PracticeInteraction[], context: Session, completed: readonly string[]) {
    const ctx = session.parse(context)
    if (scenario === 'A' && ctx.formalStarted) return null
    const order: PracticeInteraction[] = scenario === 'A' ? ['SINGLE_CHOICE', 'SJT_SINGLE', ...interactions] : interactions
    for (const kind of order) {
      const exercise = catalog.get(kind)
      if (!exercise) throw new Error('Unknown practice interaction')
      if (!completed.includes(receipt(ctx, exercise))) return { kind, practiceId: exercise.practiceId }
    }
    return null
  }
  // PR2 supplies the authenticated session and saved confirmations. Exercise responses never enter a native FINAL.
  function currentPage(kind: PracticeInteraction, context: Session, confirmed: readonly string[], completed: readonly string[] = []) {
    const ctx = session.parse(context), ex = catalog.get(kind)
    if (!ex || (scenario === 'A' && ctx.formalStarted)) throw new Error('Practice unavailable')
    if (scenario === 'A') {
      const first = catalog.get('SINGLE_CHOICE')!, second = catalog.get('SJT_SINGLE')!
      if ((ex !== first && !completed.includes(receipt(ctx, first))) || (ex !== first && ex !== second && !completed.includes(receipt(ctx, second)))) {
        throw new Error('Prior practice is incomplete')
      }
    }
    const prefix = identity(ctx, ex)
    if (confirmed.length > ex.pages.length + 1) throw new Error('Invalid practice history')
    for (const [i, pageId] of confirmed.entries()) if (pageId !== prefix + '-' + i) throw new Error('Invalid practice history')
    const page: Page | undefined = confirmed.length === ex.pages.length ? { kind: 'FEEDBACK', text: ex.feedback } : ex.pages[confirmed.length]
    return page ? { practiceId: ex.practiceId, pageId: prefix + '-' + confirmed.length, page: structuredClone(page) } : null
  }
  function confirmCompletion(kind: PracticeInteraction, ctx: Session, confirmed: readonly string[], completed: readonly string[] = []) {
    if (currentPage(kind, ctx, confirmed, completed) !== null) throw new Error('Practice is incomplete')
    return receipt(ctx, catalog.get(kind)!)
  }
  function completedInteractions(context:Session,completed:readonly string[]) {
    const ctx=session.parse(context)
    return [...catalog.keys()].filter(kind=>completed.includes(receipt(ctx,catalog.get(kind)!)))
  }
  return { contentHash, nextPractice, currentPage, confirmCompletion, completedInteractions }
}
