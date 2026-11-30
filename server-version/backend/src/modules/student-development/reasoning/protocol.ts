import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { seededRandom, shuffleInPlace } from '../../cognitive/randomization-primitives'
import { studentDevelopmentManifest } from '../plans'
import { PRIVATE_STUDENT_BANK_SHA256, StudentDevelopmentProtocolError } from '../private-bank'
import type { ReasoningBand, ReasoningBank, ReasoningForm, ReasoningMaterial, ReasoningTask } from './materials'

const difficulty = [1, 2, 3] as const
const selector = z.object({ ids: z.array(z.number().int().min(1).max(36)) })
const selectors = {
  G_A: z.object({ G01: selector, G02: selector, G03: selector }).parse(studentDevelopmentManifest.selectors.G_A),
  G_B: z.object({ G01: selector, G02: selector, G03: selector }).parse(studentDevelopmentManifest.selectors.G_B),
}

type Scope = {
  task: ReasoningTask
  band: ReasoningBand
  form: ReasoningForm
  seed: string
  caseBinding: string
}
type Phase = 'G_A' | 'G_B' | 'FULL_FIRST' | 'FULL_SECOND'
const fail = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }
const isFirst = (phase: Phase) => phase === 'G_A' || phase === 'FULL_FIRST'
const byScope = (bank: ReasoningBank, scope: Scope): readonly ReasoningMaterial[] =>
  bank[scope.task].filter(row => row.task === scope.task && row.band === scope.band && row.form === scope.form)
const numberOf = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1))

type FrozenPlanData = Scope & {
  phase: Phase
  priorPlanHash: string | null
  materialDigest: string
  maxTaskMs: number
  perItemMs: number
  practice: string[]
  formal: { id: string; difficulty: typeof difficulty[number] }[]
}

export type ReasoningPlan = Readonly<FrozenPlanData & { planHash: string }>

function buildPlan(bank: ReasoningBank, scope: Scope, phase: Phase, priorPlanHash: string | null): ReasoningPlan {
  if (!scope.seed || !/^[a-f0-9]{64}$/.test(scope.caseBinding)) return fail()
  const items = byScope(bank, scope)
  const practice = items.filter(row => row.stage === 'PRACTICE').map(row => row.id).sort()
  const formal = items.filter(row => row.stage === 'FORMAL')
  if (practice.length !== 4 || formal.length !== 36 || new Set(formal.map(row => numberOf(row.id))).size !== 36) return fail()
  const selected = selectors[isFirst(phase) ? 'G_A' : 'G_B'][scope.task].ids
  const countPerLevel = isFirst(phase) ? 4 : 8
  const selectedRows = formal.filter(row => selected.includes(numberOf(row.id)))
  const shuffledByLevel = difficulty.map(level => {
    const rows = selectedRows.filter(row => row.difficulty === level).sort((a, b) => a.id.localeCompare(b.id, 'en'))
    if (rows.length !== countPerLevel) return fail()
    return shuffleInPlace(rows, seededRandom(scope.seed, [scope.task, phase, level].join('/')))
  })
  const ordered = Array.from({ length: countPerLevel }, (_, index) => shuffledByLevel.map(group => ({
    id: group[index].id, difficulty: group[index].difficulty,
  }))).flat()
  const plan: FrozenPlanData = {
    ...scope, phase, priorPlanHash, materialDigest: PRIVATE_STUDENT_BANK_SHA256,
    maxTaskMs: (isFirst(phase) ? 12 : 24) * 60_000,
    perItemMs: scope.task === 'G01' ? 60_000 : 90_000,
    practice, formal: ordered,
  }
  return retainImmutableCanonicalValue({ ...plan, planHash: canonicalHash(plan) })
}

/** The caller supplies the prior frozen plan after checking the exact School case and assignment scope. */
export function freezeReasoningPlan(bank: ReasoningBank, scope: Scope, phase: Phase, prior?: ReasoningPlan): ReasoningPlan {
  if (isFirst(phase)) {
    if (prior) return fail()
    return buildPlan(bank, scope, phase, null)
  }
  if (!prior || prior.phase !== (phase === 'G_B' ? 'G_A' : 'FULL_FIRST')
    || prior.task !== scope.task || prior.band !== scope.band || prior.form !== scope.form || prior.caseBinding !== scope.caseBinding)
    return fail()
  const { planHash, ...priorData } = prior
  if (canonicalHash(priorData) !== planHash || buildPlan(bank, { ...scope, seed: prior.seed }, prior.phase, null).planHash !== planHash)
    return fail()
  const proposed = buildPlan(bank, scope, phase, planHash)
  const priorIds = new Set(prior.formal.map(row => row.id))
  if (proposed.formal.some(item => priorIds.has(item.id))) return fail()
  return proposed
}
