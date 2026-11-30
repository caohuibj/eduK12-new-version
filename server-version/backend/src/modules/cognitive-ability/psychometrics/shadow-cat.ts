import { canonicalHash } from '../../assessment-runtime/canonical'
import { cognitiveAbilityVersionRefSchema, type CognitiveAbilityVersionRef } from '../contract/freeze'
import { sameAbilityVersion } from './releases'
import { seededRandom } from '../../cognitive/randomization-primitives'
import { information2pl, probability2pl, TwoPlPosterior, validate2plItems, type EapEstimate, type TwoPlItem } from './irt'

export interface ShadowCatBank {
  bankVersion: CognitiveAbilityVersionRef
  calibrationVersion: CognitiveAbilityVersionRef
  mode: 'choice' | 'constructed'
  items: readonly TwoPlItem[]
}

/** Fingerprint the exact item parameters before offline replay. Sorting by
 * identity makes this independent of arbitrary artifact serialization order. */
export function shadowParameterDigest(items: readonly TwoPlItem[]): string {
  return canonicalHash(items.map(({ itemId, familyId, contentGroup, a, b }) => ({ itemId, familyId, contentGroup, a, b }))
    .sort((left, right) => left.itemId < right.itemId ? -1 : Number(left.itemId > right.itemId)))
}

export interface ShadowCatPolicy {
  ageBand: 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7'
  minimumByGroup: Readonly<Record<string, number>>
}

export type ShadowStopReason =
  | 'PRECISION'
  | 'MAX_ITEMS'
  | 'BANK_MISMATCH'
  | 'INSUFFICIENT_CANDIDATES'
  | 'OUTSIDE_RANGE'
  | 'MISSING_SHADOW_RESPONSE'

export interface ShadowCatResult {
  stopReason: ShadowStopReason
  administeredIds: string[]
  blueprintMet: boolean
  estimate: EapEstimate
}

function prepareShadowCat(bank: ShadowCatBank, policy: ShadowCatPolicy) {
  const byId = validate2plItems(bank.items)
  if (!cognitiveAbilityVersionRefSchema.safeParse(bank.bankVersion).success ||
    !cognitiveAbilityVersionRefSchema.safeParse(bank.calibrationVersion).success || !['choice', 'constructed'].includes(bank.mode) ||
    !/^A[0-7]$/.test(policy.ageBand)) throw new Error('INVALID_SHADOW_CAT_IDENTITY')

  const limits = policy.ageBand === 'A0' ? { min: 12, max: 20, se: 0.45 } : { min: 18, max: 30, se: 0.35 }
  const groups = Object.entries(policy.minimumByGroup)
  if (!groups.length || groups.some(([group, min]) => !group || !Number.isSafeInteger(min) || min <= 0) ||
    groups.reduce((total, [, min]) => total + min, 0) > limits.max) throw new Error('INVALID_CONTENT_BLUEPRINT')

  const families = new Map<string, string>()
  for (const item of byId.values()) {
    const group = families.get(item.familyId)
    if (group !== undefined && group !== item.contentGroup) throw new Error('AMBIGUOUS_FAMILY_CONTENT_GROUP')
    families.set(item.familyId, item.contentGroup)
  }
  return { byId, families, bank, groups, limits }
}

type PreparedShadowCat = ReturnType<typeof prepareShadowCat>
type ShadowResponse = (itemId: string) => 0 | 1 | null | undefined

function executeShadowCat(prepared: PreparedShadowCat, seed: string, responseFor: ShadowResponse): ShadowCatResult {
  const random = seededRandom(seed, 'cognitive-ability-shadow-cat-v1')
  const posterior = new TwoPlPosterior()
  const administeredIds: string[] = []
  const usedFamilies = new Set<string>()
  const groupCounts = new Map<string, number>()
  let estimate = posterior.estimate()
  let blueprintMet = false

  function stop(stopReason: ShadowStopReason): ShadowCatResult {
    return { stopReason, administeredIds, blueprintMet, estimate }
  }

  const { limits, families, groups, byId } = prepared
  while (administeredIds.length < limits.max) {
    const slotsLeft = limits.max - administeredIds.length
    const deficits = new Map(groups.map(([group, minimum]) => [group, Math.max(0, minimum - (groupCounts.get(group) ?? 0))]))
    const need = Array.from(deficits.values()).reduce((total, value) => total + value, 0)
    const availableByGroup = new Map<string, number>()
    for (const [family, group] of families) {
      if (!usedFamilies.has(family)) availableByGroup.set(group, (availableByGroup.get(group) ?? 0) + 1)
    }
    if (families.size - usedFamilies.size < Math.max(1, limits.min - administeredIds.length) ||
      [...deficits].some(([group, deficit]) => deficit > (availableByGroup.get(group) ?? 0))) {
      return stop('INSUFFICIENT_CANDIDATES')
    }

    const ranked: Array<{ item: TwoPlItem; information: number }> = []
    for (const item of byId.values()) {
      if (usedFamilies.has(item.familyId) || (slotsLeft === need && !deficits.get(item.contentGroup))) continue
      ranked.push({ item, information: information2pl(item, estimate.theta ?? 0) })
    }
    ranked.sort((left, right) => right.information - left.information ||
      (left.item.itemId < right.item.itemId ? -1 : Number(left.item.itemId > right.item.itemId)))
    if (!ranked.length) return stop('INSUFFICIENT_CANDIDATES')
    const { item } = ranked[Math.floor(random() * Math.min(5, ranked.length))]
    const response = responseFor(item.itemId)
    if (response === undefined) return stop('MISSING_SHADOW_RESPONSE')

    posterior.observe(item, response)
    administeredIds.push(item.itemId)
    usedFamilies.add(item.familyId)
    groupCounts.set(item.contentGroup, (groupCounts.get(item.contentGroup) ?? 0) + 1)
    estimate = posterior.estimate()
    blueprintMet = groups.every(([group, min]) => (groupCounts.get(group) ?? 0) >= min)
    if (estimate.outsideRange) return stop('OUTSIDE_RANGE')
    if (estimate.answered >= limits.min && estimate.se !== null && estimate.se <= limits.se && blueprintMet) {
      return stop('PRECISION')
    }
  }
  return stop('MAX_ITEMS')
}

/** Offline replay over pre-recorded responses. Missing historical responses
 * end the replay. This function does not issue an item to a participant. */
export function runShadowCat(input: {
  bank: ShadowCatBank
  expectedIdentity: Omit<ShadowCatBank, 'items'> & { parameterSha256: string }
  policy: ShadowCatPolicy
  seed: string
  responseFor: ShadowResponse
}): ShadowCatResult {
  const { bank, expectedIdentity } = input
  if (!cognitiveAbilityVersionRefSchema.safeParse(bank.bankVersion).success ||
    !cognitiveAbilityVersionRefSchema.safeParse(bank.calibrationVersion).success ||
    !cognitiveAbilityVersionRefSchema.safeParse(expectedIdentity.bankVersion).success ||
    !cognitiveAbilityVersionRefSchema.safeParse(expectedIdentity.calibrationVersion).success ||
    !sameAbilityVersion(bank.bankVersion, expectedIdentity.bankVersion) ||
    !sameAbilityVersion(bank.calibrationVersion, expectedIdentity.calibrationVersion) ||
    bank.mode !== expectedIdentity.mode || !/^[a-f0-9]{64}$/.test(expectedIdentity.parameterSha256)) {
    return { stopReason: 'BANK_MISMATCH', administeredIds: [], blueprintMet: false, estimate: new TwoPlPosterior().estimate() }
  }
  const prepared = prepareShadowCat(bank, input.policy)
  if (shadowParameterDigest(bank.items) !== expectedIdentity.parameterSha256) {
    return { stopReason: 'BANK_MISMATCH', administeredIds: [], blueprintMet: false, estimate: new TwoPlPosterior().estimate() }
  }
  return executeShadowCat(prepared, input.seed, input.responseFor)
}

const itemExposureTarget = 0.20
const familyExposureTarget = 0.25

/** Synthetic draws are evaluation output only and carry no calibration
 * or norm release identity. This function performs no I/O or persistence. */
export function simulateShadowCat(input: {
  bank: ShadowCatBank
  policy: ShadowCatPolicy
  seed: string
  replicationsPerCell?: number
  abilityGrid?: readonly number[]
}) {
  const prepared = prepareShadowCat(input.bank, input.policy)
  const grid = input.abilityGrid ?? Array.from({ length: 13 }, (_, index) => (index - 6) / 2)
  const repetitions = input.replicationsPerCell ?? 1000
  if (grid.length < 1 || grid.length > 13 || new Set(grid).size !== grid.length ||
    grid.some(value => !Number.isFinite(value) || Math.abs(value) > 3) ||
    !Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 1000) throw new Error('INVALID_SIMULATION_DESIGN')

  const exposures = new Map<string, number>()
  const familyExposures = new Map<string, number>()
  const cells = grid.map(trueTheta => {
    let error = 0, squaredError = 0, scored = 0, covered = 0, totalItems = 0, contentMatched = 0
    const stops: Partial<Record<ShadowStopReason, number>> = {}
    for (let index = 0; index < repetitions; index++) {
      const seed = JSON.stringify([input.seed, trueTheta, index])
      const random = seededRandom(seed, 'cognitive-ability-shadow-response-v1')
      const session = executeShadowCat(prepared, seed, itemId => (
        random() < probability2pl(prepared.byId.get(itemId)!, trueTheta) ? 1 : 0
      ))
      stops[session.stopReason] = (stops[session.stopReason] ?? 0) + 1
      contentMatched += Number(session.blueprintMet)
      totalItems += session.administeredIds.length
      for (const id of session.administeredIds) {
        const family = prepared.byId.get(id)!.familyId
        exposures.set(id, (exposures.get(id) ?? 0) + 1)
        familyExposures.set(family, (familyExposures.get(family) ?? 0) + 1)
      }
      const { theta, se, outsideRange } = session.estimate
      if (theta === null || se === null || outsideRange) continue
      scored++
      error += theta - trueTheta
      squaredError += (theta - trueTheta) ** 2
      covered += Number(Math.abs(theta - trueTheta) <= 1.96 * se)
    }
    return {
      trueTheta, cases: repetitions, scored,
      bias: scored ? error / scored : null,
      rmse: scored ? Math.sqrt(squaredError / scored) : null,
      coverage95: scored ? covered / scored : null,
      meanItems: totalItems / repetitions,
      contentCompliance: contentMatched / repetitions,
      stops,
    }
  })

  const population = repetitions * grid.length
  const summarize = (keys: Iterable<string>, counts: ReadonlyMap<string, number>, target: number) =>
    Array.from(keys, id => ({ id, rate: (counts.get(id) ?? 0) / population, target }))

  const itemExposure = summarize(prepared.byId.keys(), exposures, itemExposureTarget)
  const familyExposure = summarize(prepared.families.keys(), familyExposures, familyExposureTarget)
  return {
    schemaVersion: 1 as const,
    purpose: 'SHADOW_CAT_SIMULATION_ONLY' as const,
    identity: {
      bankVersion: { ...input.bank.bankVersion },
      calibrationVersion: { ...input.bank.calibrationVersion },
      mode: input.bank.mode,
      parameterSha256: shadowParameterDigest(input.bank.items),
    },
    cells,
    itemExposure,
    familyExposure,
    exposureTargetsMet: [...itemExposure, ...familyExposure].every(item => item.rate <= item.target),
  }
}
