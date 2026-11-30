import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { seededRandom, shuffleInPlace } from '../../cognitive/randomization-primitives'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { DynamicConfig, ScienceConfig } from './identity'
import { dynamicDomain, dynamicStages, itemOrdinal, stageOf, type DynamicStage, type SpecialtyBank } from './materials'
import { developmentBand } from '../plans'

const hour = 60 * 60_000
const stageCounts = { PRE: 6, DEMO: 2, GUIDED: 4, NEAR: 6, FAR: 6, DELAY: 6 } as const
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const initialVisitEvidence = z.object({
  band: developmentBand, form: z.enum(['A', 'B']), domain: dynamicDomain, caseBinding: hash,
  initialPlanHash: hash, initialFinalHash: hash, completedAtMs: z.number().int().nonnegative(),
  nearAccuracy: z.number().min(0).max(1).nullable(),
}).strict()
export type InitialVisitEvidence = z.infer<typeof initialVisitEvidence>

function referenceFailure(): never { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export function validateDelayWindow(completedAtMs: number, admissionMs: number) {
  if (!Number.isSafeInteger(completedAtMs) || !Number.isSafeInteger(admissionMs)
    || admissionMs - completedAtMs < 20 * hour || admissionMs - completedAtMs > 36 * hour) {
    return referenceFailure()
  }
}

export function freezeDynamicPlan(
  bank: SpecialtyBank, config: DynamicConfig, scope: { seed: string; caseBinding: string; admissionMs: number }, prior?: InitialVisitEvidence,
) {
  if (!hash.safeParse(scope.caseBinding).success || !scope.seed || !Number.isSafeInteger(scope.admissionMs)) return referenceFailure()
  if (config.visit === 'DELAY') {
    if (!prior || !initialVisitEvidence.safeParse(prior).success || prior.caseBinding !== scope.caseBinding
      || prior.band !== config.band || prior.form !== config.form || prior.domain !== config.domain) return referenceFailure()
    validateDelayWindow(prior.completedAtMs, scope.admissionMs)
  } else if (prior) return referenceFailure()
  const scoped = bank.G04.filter(item => item.band === config.band && item.form === config.form && item.domain === config.domain)
  const observed = new Set(scoped.filter(item => stageOf(item) !== 'DELAY').flatMap(item => [
    item.stimulus.input.join(','), ...item.stimulus.examples.map(example => example.input.join(',')),
  ]))
  const delayInputs = scoped.filter(item => stageOf(item) === 'DELAY').map(item => item.stimulus.input.join(','))
  if (new Set(delayInputs).size !== stageCounts.DELAY || delayInputs.some(input => observed.has(input))) return referenceFailure()

  const stages = dynamicStages.flatMap(stage => {
    const rows = scoped.filter(row => stageOf(row) === stage).sort((a, b) => itemOrdinal(a.id) - itemOrdinal(b.id))
    if (rows.length !== stageCounts[stage] || rows.some((item, i) => itemOrdinal(item.id) !== i + 1)) return referenceFailure()
    if ((config.visit === 'DELAY') !== (stage === 'DELAY')) return []
    return [{ stage, ids: rows.map(row => row.id) }]
  })
  const data = { task: 'G04' as const, config, ...scope, prior: prior ?? null, stages,
    maxMs: config.visit === 'INITIAL' ? 25 * 60_000 : 8 * 60_000, itemMs: 60_000, demoMs: 90_000, demoMinimumMs: 10_000 }
  return retainImmutableCanonicalValue({ ...data, planHash: canonicalHash(data) })
}
export type DynamicPlan = ReturnType<typeof freezeDynamicPlan>

export function freezeSciencePlan(bank: SpecialtyBank, config: ScienceConfig, seed: string) {
  if (!seed) return referenceFailure()
  const count = config.mode === 'research' ? 18 : 12
  const scoped = bank.G06.filter(item => item.band === config.band && item.form === config.form)
  const interleaving = seededRandom(seed, 'G06/domain-order')() < 0.5 ? ['DESIGN', 'EVIDENCE'] as const : ['EVIDENCE', 'DESIGN'] as const
  const groups = interleaving.map(stage => {
    const rows = scoped.filter(item => item.stage === stage).sort((a, b) => itemOrdinal(a.id) - itemOrdinal(b.id))
    if (rows.length !== 18 || rows.some((item, i) => itemOrdinal(item.id) !== i + 1)) return referenceFailure()
    return shuffleInPlace(rows.slice(0, count), seededRandom(seed, 'G06/' + stage))
  })
  const items = Array.from({ length: count }, (_, index) => groups.map(group => ({ itemId: group[index].id, stage: group[index].stage }))).flat()
  const data = { task: 'G06' as const, config, seed, items, maxMs: (config.mode === 'research' ? 40 : 30) * 60_000, itemMs: 60_000 }
  return retainImmutableCanonicalValue({ ...data, planHash: canonicalHash(data) })
}
export type SciencePlan = ReturnType<typeof freezeSciencePlan>

export function dynamicStageItemIds(plan: DynamicPlan, stage: DynamicStage) {
  return plan.stages.find(row => row.stage === stage)?.ids ?? []
}
