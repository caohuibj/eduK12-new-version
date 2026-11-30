import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { parseFrozenCognitiveAbilityBinding, type FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { cognitiveAbilityDomains, cognitiveAbilityProducts, type CognitiveAbilityDomain } from '../contract/manifest'
import { estimateGradedResponseEap, type GradedResponseTrial } from './graded-response'
import { estimate2plEap, type BinaryTrial } from './irt'
import {
  calibrationMatchesBinding, cognitiveAbilityNormSource, isVerifiedAbilityRelease, sameAbilityVersion, scientificScopeMatches,
  type AdministrationSetting, type ApprovedCalibrationRelease, type ApprovedCompositeRelease, type ApprovedNormRelease, type NormIndicatorId,
} from './releases'

interface Percentile {
  lower: number
  upper: number
}

interface Score {
  z: number
  standardScore: number
  percentile: Percentile | null
  interval95: { lower: number; upper: number } | null
}

type ReferenceUnavailable = {
  status: 'REFERENCE_UNAVAILABLE' | 'INCOMPLETE_DOMAIN' | 'OUTSIDE_RANGE'
  referenceMode: 'none'
  z: null
  standardScore: null
  percentile: null
  interval95: null
}
type AvailableScore = Score & { status: 'AVAILABLE'; referenceMode: 'approved_local_norm' }
export type ReferenceScore = ReferenceUnavailable | AvailableScore

function unavailable(status: ReferenceUnavailable['status'] = 'REFERENCE_UNAVAILABLE'): ReferenceUnavailable {
  return { status, referenceMode: 'none', z: null, standardScore: null, percentile: null, interval95: null }
}

const localScaleMean = 100
const localScaleSd = 15

function standardize(z: number, percentile: Percentile | null, reliability: number | null): ReferenceScore {
  const standardScore = localScaleMean + localScaleSd * z
  if (!Number.isFinite(standardScore)) return unavailable()
  const intervalHalfWidth = reliability === null ? null : 1.96 * localScaleSd * Math.sqrt(1 - reliability)
  return {
    status: 'AVAILABLE', referenceMode: 'approved_local_norm', z, standardScore, percentile,
    interval95: intervalHalfWidth === null ? null :
      { lower: standardScore - intervalHalfWidth, upper: standardScore + intervalHalfWidth },
  }
}

function interpolatePercentile(left: Percentile | null, right: Percentile | null, weight: number): Percentile | null {
  if (!left || !right) return null
  return { lower: left.lower + (right.lower - left.lower) * weight, upper: left.upper + (right.upper - left.upper) * weight }
}

function fitNorm(score: number, norm: ApprovedNormRelease['payload']['indicators'][number]) {
  const upper = norm.mapping.findIndex(point => point.sourceScore >= score)
  if (upper < 0) return null
  const right = norm.mapping[upper]
  if (right.sourceScore === score) return { z: right.z, percentile: right.percentile }
  if (upper === 0 || norm.interpolation === 'none') return null
  const left = norm.mapping[upper - 1]
  const weight = (score - left.sourceScore) / (right.sourceScore - left.sourceScore)
  return {
    z: left.z + (right.z - left.z) * weight,
    percentile: interpolatePercentile(left.percentile, right.percentile, weight),
  }
}

interface IndicatorInput {
  indicatorId: NormIndicatorId
  /** Identifier of a verified parent FINAL and report inputs, from server authority. */
  aggregateInputHash: string
  bindings: readonly FrozenCognitiveAbilityBinding[]
  setting: AdministrationSetting
  quality: 'VALID' | 'INCOMPLETE' | 'PENDING_RATING' | 'INVALID'
  measurement:
    | { type: 'raw'; score: number | null }
    | { type: 'binary_trials'; trials: readonly BinaryTrial[] }
    | { type: 'graded_trials'; trials: readonly GradedResponseTrial[] }
  norm?: ApprovedNormRelease | null
  calibration?: ApprovedCalibrationRelease | null
}

export type IndicatorScore = ReferenceScore & {
  indicatorId: NormIndicatorId
  posteriorSE: number | null
}

const verifiedScoreInputs = new WeakMap<IndicatorScore, {
  first: FrozenCognitiveAbilityBinding
  setting: AdministrationSetting
  aggregateInputHash: string
  norm: ApprovedNormRelease
}>()

function sourceHash(sources: readonly ReturnType<typeof cognitiveAbilityNormSource>[]): string {
  return canonicalHash(sources.map(source => canonicalHash(source)).sort())
}

export function scoreApprovedIndicator(input: IndicatorInput): IndicatorScore {
  const { norm, calibration } = input
  const fail = (status?: ReferenceUnavailable['status']): IndicatorScore =>
    ({ indicatorId: input.indicatorId, posteriorSE: null, ...unavailable(status) })
  if (!norm || !isVerifiedAbilityRelease(norm) || norm.payload.kind !== 'NORM' || input.quality !== 'VALID' ||
    !/^[a-f0-9]{64}$/.test(input.aggregateInputHash) || !input.bindings.length) return fail()

  const indicator = norm.payload.indicators.find(row => row.indicatorId === input.indicatorId)
  if (!indicator) return fail()
  let bindings: FrozenCognitiveAbilityBinding[]
  try {
    bindings = input.bindings.map(raw => {
      const value = parseFrozenCognitiveAbilityBinding(raw)
      if (!value) throw new Error('MISSING_FROZEN_BINDING')
      return value
    })
  } catch {
    return fail()
  }
  const first = bindings[0]
  if (bindings.some(binding => !scientificScopeMatches(norm.payload.scope, binding, input.setting) ||
    !sameAbilityVersion(norm.ref, binding.normVersion) ||
    !sameAbilityVersion(first.compositeVersion, binding.compositeVersion) || first.ageMonths !== binding.ageMonths) ||
    sourceHash(indicator.sources) !== sourceHash(bindings.map(cognitiveAbilityNormSource))) return fail()

  let score: number
  let posteriorSE: number | null = null
  if (input.measurement.type === 'raw') {
    if (indicator.scoreType !== 'raw' || input.measurement.score === null || !Number.isFinite(input.measurement.score)) return fail()
    score = input.measurement.score
  } else {
    if (indicator.scoreType !== 'theta' || !calibration || bindings.length !== 1 ||
      !calibrationMatchesBinding(calibration, first, input.setting) ||
      !sameAbilityVersion(indicator.calibrationVersion, calibration.ref)) return fail()
    const { trials } = input.measurement
    const presented = new Set(trials.map(trial => trial.itemId))
    if (trials.length !== first.itemIds.length || presented.size !== trials.length ||
      first.itemIds.some(itemId => !presented.has(itemId))) return fail()
    try {
      const model = calibration.payload
      const estimate = model.model === 'GRM' && input.measurement.type === 'graded_trials'
        ? estimateGradedResponseEap(model.items, input.measurement.trials)
        : model.model !== 'GRM' && input.measurement.type === 'binary_trials'
          ? estimate2plEap(model.items, input.measurement.trials) : null
      if (!estimate) return fail()
      if (estimate.outsideRange) return fail('OUTSIDE_RANGE')
      if (estimate.theta === null || estimate.answered / trials.length < 0.80) return fail()
      score = estimate.theta
      posteriorSE = estimate.se
    } catch {
      return fail()
    }
  }
  const fitted = fitNorm(score, indicator)
  if (!fitted) return fail('OUTSIDE_RANGE')
  const reference = standardize(fitted.z, fitted.percentile, indicator.scoreType === 'raw' ? indicator.reliability : null)
  const output = retainImmutableCanonicalValue({
    indicatorId: input.indicatorId, posteriorSE, ...reference,
  })
  if (output.status === 'AVAILABLE') verifiedScoreInputs.set(output, {
    first, setting: input.setting, aggregateInputHash: input.aggregateInputHash, norm,
  })
  return output
}

type Normalization = NonNullable<ApprovedCompositeRelease['payload']['general']>

function distributionPercentile(z: number, points: Normalization['percentileTable']): Percentile | null {
  const rightIndex = points.findIndex(point => point.z >= z)
  if (rightIndex < 0) return null
  const right = points[rightIndex]
  if (right.z === z) return right.percentile
  if (rightIndex === 0) return null
  const left = points[rightIndex - 1]
  return interpolatePercentile(left.percentile, right.percentile, (z - left.z) / (right.z - left.z))
}

function aggregate(scores: readonly AvailableScore[], normalization: Normalization): ReferenceScore {
  const average = scores.reduce((total, score) => total + score.z, 0) / scores.length
  const z = (average - normalization.mean) / normalization.sd
  return standardize(z, distributionPercentile(z, normalization.percentileTable), normalization.reliability)
}

export function scoreApprovedComposite(input: {
  aggregateInputHash: string
  batteryForm: 'CORE' | 'SHORT' | 'PRESCHOOL' | 'EXTENSION'
  indicators: readonly IndicatorScore[]
  composite?: ApprovedCompositeRelease | null
}): { domains: Record<CognitiveAbilityDomain, ReferenceScore>; general: ReferenceScore } {
  const domains: Record<CognitiveAbilityDomain, ReferenceScore> = {
    Gc: unavailable(), Gv: unavailable(), Gf: unavailable(), Gwm: unavailable(), Gs: unavailable(),
  }
  const { composite } = input
  if (input.batteryForm !== 'CORE' || !composite || !isVerifiedAbilityRelease(composite) || composite.payload.kind !== 'COMPOSITE') {
    return { domains, general: unavailable() }
  }

  const usable = new Map<NormIndicatorId, AvailableScore>()
  const duplicate = new Set<NormIndicatorId>()
  let ageMonths: number | null | undefined
  for (const score of input.indicators) {
    const origin = verifiedScoreInputs.get(score)
    if (score.status !== 'AVAILABLE' || !origin || origin.aggregateInputHash !== input.aggregateInputHash ||
      !sameAbilityVersion(origin.norm.ref, composite.payload.normVersion) ||
      !sameAbilityVersion(origin.first.compositeVersion, composite.ref) ||
      !scientificScopeMatches(composite.payload.scope, origin.first, origin.setting)) continue
    if (ageMonths !== undefined && ageMonths !== origin.first.ageMonths) return { domains, general: unavailable() }
    ageMonths = origin.first.ageMonths
    if (usable.has(score.indicatorId)) duplicate.add(score.indicatorId)
    usable.set(score.indicatorId, score)
  }
  for (const id of duplicate) usable.delete(id)

  const core = ['A1', 'A2', 'A3', 'A4'].includes(composite.payload.scope.ageBand)
    ? cognitiveAbilityProducts.ECAB.childCore : cognitiveAbilityProducts.ECAB.adultCore
  for (const domain of cognitiveAbilityDomains) {
    const normalization = composite.payload.domains[domain]
    if (!normalization) continue
    const scores = core[domain].map(tasks => usable.get(tasks.join('_') as NormIndicatorId))
    domains[domain] = scores.every((score): score is AvailableScore => score !== undefined)
      ? aggregate(scores, normalization) : unavailable('INCOMPLETE_DOMAIN')
  }
  const coreScores = cognitiveAbilityDomains.map(domain => domains[domain])
  const general = composite.payload.general === null ? unavailable()
    : coreScores.every((score): score is AvailableScore => score.status === 'AVAILABLE')
      ? aggregate(coreScores, composite.payload.general) : unavailable('INCOMPLETE_DOMAIN')
  return { domains, general }
}
