import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { specialtyChoice, stageOf, type DynamicStage, type SpecialtyBank } from './materials'
import { dynamicStageItemIds, type DynamicPlan, type SciencePlan } from './objective-plans'

const omission = z.enum(['SKIPPED', 'TIMEOUT', 'FOCUS_LOSS', 'INTERRUPTED'])
const elapsed = z.number().int().nonnegative()
export const objectiveObservation = z.object({
  itemId: z.string().min(1).max(80), choice: specialtyChoice.nullable(), omission: omission.optional(), elapsedMs: elapsed,
}).strict()
export type ObjectiveObservation = z.infer<typeof objectiveObservation>
const hint = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
export const guidedObservation = z.object({
  itemId: z.string().min(1).max(80),
  attempts: z.array(z.object({ choice: specialtyChoice, level: hint }).strict()).max(4),
  maxHint: hint, completed: z.boolean(), elapsedMs: elapsed,
}).strict()
export type GuidedObservation = z.infer<typeof guidedObservation>

type Counts = {
  planned: number; presented: number; answered: number; valid: number; correct: number; accuracy: number | null
}
const empty = (planned: number): Counts => ({ planned, presented: 0, answered: 0, valid: 0, correct: 0, accuracy: null })
const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

function add(counts: Counts, record: ObjectiveObservation, item: { id: string; key: string; options: readonly { id: string }[] }, maxMs: number) {
  if (record.itemId !== item.id || (record.choice === null) !== Boolean(record.omission)
    || (record.choice !== null && (record.elapsedMs >= maxMs || !item.options.some(option => option.id === record.choice)))) return fail()
  counts.presented++
  if (record.choice !== null) {
    counts.answered++
    counts.valid++
    counts.correct += Number(record.choice === item.key)
  }
}

function rate(group: Counts, threshold: number) {
  return { ...group, accuracy: group.valid >= threshold ? group.correct / group.valid : null }
}
const difference = (compare: number | null, baseline: number | null) =>
  compare === null || baseline === null ? null : 100 * (compare - baseline)

const objectiveStages = ['PRE', 'NEAR', 'FAR', 'DELAY'] as const
type DynamicObjective = typeof objectiveStages[number]

export function scoreDynamic(
  bank: SpecialtyBank, plan: DynamicPlan, observations: Record<DynamicObjective, readonly ObjectiveObservation[]>,
  guided: readonly GuidedObservation[],
) {
  const items = new Map(bank.G04.map(item => [item.id, item]))
  const results = Object.fromEntries(objectiveStages.map(stage => {
    const expected = dynamicStageItemIds(plan, stage)
    const counts = empty(expected.length)
    if (observations[stage].length > expected.length) return fail()
    observations[stage].forEach((row, index) => {
      const material = items.get(expected[index])
      if (!material || stageOf(material) !== stage) return fail()
      add(counts, row, material, plan.itemMs)
    })
    return [stage, rate(counts, 5)]
  })) as Record<DynamicObjective, Counts>

  const expectedGuided = dynamicStageItemIds(plan, 'GUIDED')
  if (guided.length > expectedGuided.length
    || ((results.NEAR.presented || results.FAR.presented) && !guided.some(row => row.completed))) return fail()
  let firstCorrect = 0
  let firstN = 0
  let finalCorrect = 0
  let finalN = 0
  const hintLevels: number[] = []
  for (let i = 0; i < guided.length; i++) {
    const record = guided[i]
    const item = items.get(expectedGuided[i])
    if (!item || item.id !== record.itemId || stageOf(item) !== 'GUIDED'
      || record.attempts.some((attempt, index) =>
        !item.options.some(option => option.id === attempt.choice) || attempt.level > record.maxHint
        || (index > 0 && (attempt.level < record.attempts[index - 1].level || record.attempts[index - 1].choice === item.key)))) return fail()
    const first = record.attempts[0]
    const last = record.attempts[record.attempts.length - 1]
    if (first?.level === 0) {
      firstN++
      firstCorrect += Number(first.choice === item.key)
    }
    if (last) {
      finalN++
      finalCorrect += Number(last.choice === item.key)
    }
    if (record.completed || record.attempts.length || record.maxHint > 0) hintLevels.push(record.maxHint)
  }
  const near = results.NEAR.accuracy
  return {
    stages: results,
    nearMinusPrePP: difference(near, results.PRE.accuracy),
    delayMinusNearPP: difference(results.DELAY.accuracy, plan.prior?.nearAccuracy ?? null),
    guidedFirstCorrect: firstCorrect, guidedFirstN: firstN,
    guidedFirstCorrectRate: firstN ? firstCorrect / firstN : null,
    guidedFinalCorrect: finalCorrect, guidedFinalN: finalN,
    guidedFinalCorrectRate: finalN ? finalCorrect / finalN : null,
    hintN: hintLevels.length, hintMean: hintLevels.length >= 3 ? hintLevels.reduce((sum, n) => sum + n, 0) / hintLevels.length : null,
    hintMax: hintLevels.length ? Math.max(...hintLevels) : null,
  }
}

export function scoreScience(bank: SpecialtyBank, plan: SciencePlan, records: readonly ObjectiveObservation[]) {
  if (records.length > plan.items.length) return fail()
  const materials = new Map(bank.G06.map(item => [item.id, item]))
  const design = empty(plan.items.length / 2)
  const evidence = empty(plan.items.length / 2)
  for (let i = 0; i < records.length; i++) {
    const expected = plan.items[i]
    const item = materials.get(expected.itemId)
    if (!item || item.stage !== expected.stage) return fail()
    add(expected.stage === 'DESIGN' ? design : evidence, records[i], item, plan.itemMs)
  }
  return { design: rate(design, Math.ceil(design.planned * 0.8)), evidence: rate(evidence, Math.ceil(evidence.planned * 0.8)) }
}

export function isDynamicObjectivePhase(stage: DynamicStage): stage is DynamicObjective {
  return stage === 'PRE' || stage === 'NEAR' || stage === 'FAR' || stage === 'DELAY'
}
