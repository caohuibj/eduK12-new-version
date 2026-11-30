import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import type { MatrixCell, MatrixGrid } from './geometry'

export type MatrixAgeBand = 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7'
export type MatrixRuleFamily = 'F01' | 'F02' | 'F03' | 'F04' | 'F05' | 'F06' | 'F07' | 'F08'
export type MatrixItemMode = 'choice' | 'construction'
export type MatrixFormUse = 'CANDIDATE' | 'REVIEWED_PILOT'

export interface MatrixFormBankItem {
  readonly itemId: string
  readonly familyId: string
  readonly bankVersion: string
  readonly mode: MatrixItemMode
  readonly ruleFamily: MatrixRuleFamily
  readonly designLevel: 1 | 2 | 3 | 4 | 5
  readonly stage: 'FORMAL' | 'PRACTICE'
  readonly stimulusHash: string
  readonly optionIds?: readonly string[]
  readonly key?: string | null
  readonly grid?: MatrixGrid
  readonly options?: readonly { readonly optionId: string; readonly cell: MatrixCell }[]
  readonly target?: MatrixCell
  readonly reviewStatus: 'DRAFT' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'
  readonly rightsStatus: 'INTERNAL_PENDING' | 'ALLOWED' | 'REVOKED'
}

export type MatrixFormProtocol =
  | { readonly kind: 'ENMR_FIXED' | 'T07_FIXED' | 'ENMR_CONSTRUCTION'; readonly band: MatrixAgeBand }
  | { readonly kind: 'ENMR_HIGH_RANGE' }
  | { readonly kind: 'ENMR_LINK'; readonly bands: readonly [MatrixAgeBand, MatrixAgeBand] }

export interface MatrixFixedForm {
  readonly schemaVersion: 1
  readonly kind: MatrixFormProtocol['kind']
  readonly role: 'A' | 'B'
  readonly formId: string
  readonly formHash: string
  readonly bankVersion: string
  readonly orderedItemIds: readonly string[]
  readonly practiceItemIds: readonly string[]
  readonly sharedAnchorIds: readonly string[]
  readonly optionsPermutation: Readonly<Record<string, readonly string[]>>
  readonly sourceHashes: Readonly<Record<string, string>>
  readonly seed: string
  readonly generatedAt: string
  readonly eligibility: {
    readonly band: MatrixAgeBand | null
    readonly mode: MatrixItemMode
    readonly use: MatrixFormUse
    readonly proctorRequired: boolean
    readonly researchOnly: boolean
  }
}

interface CompileMatrixFormsInput {
  readonly bankVersion: string
  readonly items: readonly MatrixFormBankItem[]
  readonly protocol: MatrixFormProtocol
  readonly seed: string
  readonly generatedAt: string
  readonly use: MatrixFormUse
  readonly excludeForms?: readonly MatrixFixedForm[]
}

type DifficultyCounts = readonly [number, number, number, number, number]
interface Blueprint {
  readonly counts: DifficultyCounts
  readonly pooledHigh?: boolean
  readonly minimumFamilies: number
  readonly optionCount: number
}

const families: readonly MatrixRuleFamily[] = ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08']
const bands: readonly MatrixAgeBand[] = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7']
const identity = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/
const sha256 = /^[a-f0-9]{64}$/

function fail(message: string): never {
  throw new Error('Matrix form: ' + message)
}

function matrixBlueprint(kind: MatrixFormProtocol['kind'], band: MatrixAgeBand | null): Blueprint {
  const younger = band === 'A0' || band === 'A1'
  const older = band !== null && bands.indexOf(band) >= 4
  const minimumFamilies = older ? 8 : 6
  if (kind === 'ENMR_HIGH_RANGE') return { counts: [0, 4, 6, 14, 0], pooledHigh: true, minimumFamilies, optionCount: 6 }
  if (kind === 'ENMR_CONSTRUCTION') {
    const counts: DifficultyCounts = band === 'A0' ? [8, 4, 0, 0, 0] : band === 'A1' ? [4, 5, 3, 0, 0] : [3, 6, 6, 3, 0]
    return { counts, minimumFamilies, optionCount: 0 }
  }
  const optionCount = younger ? 3 : older ? 6 : 4
  if (kind === 'T07_FIXED') {
    const counts: DifficultyCounts = band === 'A0' ? [6, 2, 0, 0, 0]
      : band === 'A1' ? [4, 5, 3, 0, 0] : older ? [3, 6, 8, 7, 0] : [3, 6, 6, 3, 0]
    return { counts, pooledHigh: older, minimumFamilies, optionCount }
  }
  if (kind === 'ENMR_LINK') {
    const counts: DifficultyCounts = band === 'A0' ? [10, 5, 0, 0, 0]
      : band === 'A1' ? [5, 7, 3, 0, 0] : older ? [2, 4, 5, 4, 0] : [3, 5, 5, 2, 0]
    return { counts, pooledHigh: older, minimumFamilies, optionCount: 4 }
  }
  const counts: DifficultyCounts = band === 'A0' ? [8, 4, 0, 0, 0]
    : band === 'A1' ? [6, 8, 4, 0, 0] : older ? [4, 8, 10, 8, 0] : [4, 8, 8, 4, 0]
  return { counts, pooledHigh: older, minimumFamilies, optionCount }
}

function bucket(item: MatrixFormBankItem, blueprint: Blueprint): number {
  return blueprint.pooledHigh && item.designLevel === 5 ? 3 : item.designLevel - 1
}

function rank<T>(values: readonly T[], seed: string, id: (value: T) => string): T[] {
  return values.map(value => ({ value, id: id(value), digest: canonicalHash([seed, id(value)]) }))
    .sort((left, right) => left.digest < right.digest ? -1 : left.digest > right.digest ? 1
      : left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
    .map(entry => entry.value)
}

function validateBank(items: readonly MatrixFormBankItem[], bankVersion: string) {
  const byId = new Map<string, MatrixFormBankItem>()
  const familySignatures = new Map<string, string>()
  const hashFamilies = new Map<string, string>()
  for (const item of items) {
    const options = item.optionIds ?? []
    const choiceValid = options.length >= 3 && options.length <= 6
      && options.every(option => identity.test(option))
      && new Set(options).size === options.length && typeof item.key === 'string' && options.includes(item.key)
    if (item.bankVersion !== bankVersion || !identity.test(item.itemId) || !identity.test(item.familyId)
      || !sha256.test(item.stimulusHash) || !families.includes(item.ruleFamily)
      || ![1, 2, 3, 4, 5].includes(item.designLevel) || byId.has(item.itemId)
      || (item.stage !== 'FORMAL' && item.stage !== 'PRACTICE')
      || (item.mode === 'choice' ? !choiceValid : item.mode !== 'construction' || options.length !== 0 || item.key != null)) {
      fail('invalid or duplicate bank item')
    }
    const familySignature = [item.mode, item.ruleFamily, item.designLevel, item.stage].join('/')
    const previousSignature = familySignatures.get(item.familyId)
    const previousHashFamily = hashFamilies.get(item.stimulusHash)
    if ((previousSignature && previousSignature !== familySignature)
      || (previousHashFamily && previousHashFamily !== item.familyId)) fail('inconsistent template family')
    familySignatures.set(item.familyId, familySignature)
    hashFamilies.set(item.stimulusHash, item.familyId)
    byId.set(item.itemId, item)
  }
  return byId
}

function eligible(item: MatrixFormBankItem, use: MatrixFormUse): boolean {
  return use === 'REVIEWED_PILOT'
    ? item.reviewStatus === 'APPROVED' && item.rightsStatus === 'ALLOWED'
    : item.reviewStatus === 'DRAFT' && item.rightsStatus === 'INTERNAL_PENDING'
}

function byFamily(items: readonly MatrixFormBankItem[]): MatrixFormBankItem[] {
  const representatives = new Map<string, MatrixFormBankItem>()
  for (const item of items) {
    const current = representatives.get(item.familyId)
    if (!current || (item.optionIds?.length ?? 0) > (current.optionIds?.length ?? 0)) representatives.set(item.familyId, item)
  }
  return [...representatives.values()]
}

function remainingCounts(blueprint: Blueprint, selected: readonly MatrixFormBankItem[]) {
  const counts = [...blueprint.counts]
  for (const item of selected) counts[bucket(item, blueprint)]--
  return counts
}

function availableFor(items: readonly MatrixFormBankItem[], blueprint: Blueprint) {
  return items.filter(item => blueprint.counts[bucket(item, blueprint)] > 0
    && (item.optionIds?.length ?? 0) >= blueprint.optionCount)
}

/** Select representatives from enough rule families before filling the exact difficulty quotas. */
function* coverageSelections(items: readonly MatrixFormBankItem[], blueprint: Blueprint, reserved: readonly MatrixFormBankItem[]) {
  const counts = remainingCounts(blueprint, reserved)
  const covered = new Set(reserved.map(item => item.ruleFamily))
  const groups = families.filter(family => !covered.has(family)).map(family => {
    const firstPerDifficulty = new Map<number, MatrixFormBankItem>()
    for (const item of items) {
      const difficulty = bucket(item, blueprint)
      if (item.ruleFamily === family && counts[difficulty] > 0 && !firstPerDifficulty.has(difficulty)) firstPerDifficulty.set(difficulty, item)
    }
    return [...firstPerDifficulty.values()]
  }).sort((left, right) => left.length - right.length)
  const picked: MatrixFormBankItem[] = []
  const required = Math.max(0, blueprint.minimumFamilies - covered.size)

  function* visit(index: number): Generator<MatrixFormBankItem[]> {
    if (picked.length === required) {
      yield [...picked]
      return
    }
    if (index + required - picked.length > groups.length) return
    for (const item of groups[index]) {
      const difficulty = bucket(item, blueprint)
      if (!counts[difficulty]) continue
      counts[difficulty]--
      picked.push(item)
      yield* visit(index + 1)
      picked.pop()
      counts[difficulty]++
    }
    yield* visit(index + 1)
  }

  if (counts.every(count => count >= 0)) yield* visit(0)
}

function withoutFamilies(items: readonly MatrixFormBankItem[], excluded: readonly MatrixFormBankItem[]) {
  const ids = new Set(excluded.map(item => item.familyId))
  return items.filter(item => !ids.has(item.familyId))
}

function fill(items: readonly MatrixFormBankItem[], blueprint: Blueprint, reserved: readonly MatrixFormBankItem[]) {
  const counts = remainingCounts(blueprint, reserved)
  const selected = [...reserved]
  for (const item of withoutFamilies(items, reserved)) {
    const difficulty = bucket(item, blueprint)
    if (counts[difficulty] <= 0) continue
    selected.push(item)
    counts[difficulty]--
  }
  return counts.every(count => count === 0) ? selected : undefined
}

function selectForm(items: readonly MatrixFormBankItem[], blueprint: Blueprint) {
  const pool = availableFor(items, blueprint)
  for (const coverage of coverageSelections(pool, blueprint, [])) {
    const selected = fill(pool, blueprint, coverage)
    if (selected) return selected
  }
  return undefined
}

function selectDisjointForms(items: readonly MatrixFormBankItem[], left: Blueprint, right: Blueprint,
  shared: readonly MatrixFormBankItem[] = []) {
  const leftPool = withoutFamilies(availableFor(items, left), shared)
  const rightPool = withoutFamilies(availableFor(items, right), shared)
  const leftNeeds = remainingCounts(left, shared)
  const rightNeeds = remainingCounts(right, shared)
  // Adjacent age blueprints only expand eligibility in a bucket. Reserve items that
  // are accessible only to the older band before consuming items from the common pool.
  const leftIds = new Set(leftPool.map(item => item.itemId))
  const preferredRight = [...rightPool.filter(item => !leftIds.has(item.itemId)), ...rightPool.filter(item => leftIds.has(item.itemId))]
  if (leftNeeds.some((count, index) => leftPool.filter(item => bucket(item, left) === index).length < count)
    || rightNeeds.some((count, index) => rightPool.filter(item => bucket(item, right) === index).length < count + leftNeeds[index])) return undefined

  for (const leftCoverage of coverageSelections(leftPool, left, shared)) {
    const remainingRight = withoutFamilies(preferredRight, leftCoverage)
    for (const rightCoverage of coverageSelections(remainingRight, right, shared)) {
      const leftForm = fill(withoutFamilies(leftPool, rightCoverage), left, [...shared, ...leftCoverage])
      if (!leftForm) continue
      const rightForm = fill(withoutFamilies(preferredRight, leftForm), right, [...shared, ...rightCoverage])
      if (rightForm) return [leftForm, rightForm] as const
    }
  }
  return undefined
}

function bindItem(item: MatrixFormBankItem) {
  return canonicalHash({
    itemId: item.itemId, familyId: item.familyId, bankVersion: item.bankVersion,
    mode: item.mode, stage: item.stage, ruleFamily: item.ruleFamily, designLevel: item.designLevel,
    stimulusHash: item.stimulusHash, optionIds: item.optionIds ?? [], key: item.key ?? null,
    grid: item.grid ?? null, options: item.options ?? null, target: item.target ?? null,
  })
}

function balancedOptions(items: readonly MatrixFormBankItem[], optionCount: number, seed: string,
  fixed: Readonly<Record<string, readonly string[]>> = {}) {
  if (optionCount === 0) return {}
  const positions = rank(Array.from({ length: optionCount }, (_, position) => position), seed + '/positions', String)
  const base = Math.floor(items.length / optionCount)
  const limits = Array<number>(optionCount).fill(base)
  for (const position of positions.slice(0, items.length % optionCount)) limits[position]++
  const fixedOptions = new Map(Object.entries(fixed))
  for (const item of items) {
    const options = fixedOptions.get(item.itemId)
    if (!options) continue
    const position = options.indexOf(item.key ?? '')
    if (position < 0) fail('invalid anchor option order')
    limits[position]--
  }
  if (limits.some(limit => limit < 0)) fail('fixed anchors obstruct balanced positions')
  const slots = limits.flatMap((limit, position) => Array.from({ length: limit }, (_, index) => ({ position, index })))
  const openPositions = rank(slots, seed + '/slots', slot => slot.position + '/' + slot.index)
  let nextSlot = 0
  const entries = items.map(item => {
    const options = fixedOptions.get(item.itemId)
    if (options) return [item.itemId, options] as const
    const key = item.key ?? fail('choice item has no key')
    const ordered = rank((item.optionIds ?? []).filter(option => option !== key), seed + '/' + item.itemId, String)
      .slice(0, optionCount - 1)
    if (ordered.length !== optionCount - 1) return fail('choice item lacks distinct alternatives')
    ordered.splice(openPositions[nextSlot++].position, 0, key)
    return [item.itemId, ordered] as const
  })
  return Object.fromEntries(entries)
}

function freezeForm(input: CompileMatrixFormsInput, picked: readonly MatrixFormBankItem[], practice: readonly MatrixFormBankItem[],
  blueprint: Blueprint, band: MatrixAgeBand | null, role: MatrixFixedForm['role'],
  shared: readonly MatrixFormBankItem[] = []): MatrixFixedForm {
  const { kind } = input.protocol
  const seed = input.seed + '/' + kind + '/' + (band ?? 'HIGH') + '/' + role
  const formal = rank(picked, seed + '/items', item => item.itemId)
  const mode = kind === 'ENMR_CONSTRUCTION' ? 'construction' : 'choice'
  const core = {
    schemaVersion: 1 as const, kind, role, bankVersion: input.bankVersion,
    orderedItemIds: formal.map(item => item.itemId),
    practiceItemIds: practice.map(item => item.itemId),
    sharedAnchorIds: shared.map(item => item.itemId),
    optionsPermutation: {
      ...balancedOptions(formal, blueprint.optionCount, seed + '/formal',
        balancedOptions(shared, blueprint.optionCount, input.seed + '/link-anchors')),
      ...balancedOptions(practice, blueprint.optionCount, seed + '/practice'),
    },
    sourceHashes: Object.fromEntries([...formal, ...practice].map(item => [item.itemId, bindItem(item)])),
    seed, generatedAt: input.generatedAt,
    eligibility: {
      band, mode, use: input.use, proctorRequired: band === 'A0',
      researchOnly: kind === 'ENMR_LINK' || kind === 'ENMR_HIGH_RANGE' || kind === 'ENMR_CONSTRUCTION',
    } as const,
  }
  const formId = [kind, band ?? 'HIGH', role, canonicalHash(core)].join('-')
  const manifest = { ...core, formId }
  return retainImmutableCanonicalValue({ ...manifest, formHash: canonicalHash(manifest) })
}

function validatePinnedForm(form: MatrixFixedForm, byId: ReadonlyMap<string, MatrixFormBankItem>) {
  const { formHash, ...manifest } = form
  const { formId, ...core } = manifest
  const { band } = form.eligibility
  const isHighRange = form.kind === 'ENMR_HIGH_RANGE'
  const isResearch = isHighRange || form.kind === 'ENMR_LINK' || form.kind === 'ENMR_CONSTRUCTION'
  if (form.schemaVersion !== 1 || (isHighRange ? band !== null : band === null || !bands.includes(band))
    || form.eligibility.researchOnly !== isResearch || form.eligibility.proctorRequired !== (band === 'A0')
    || form.eligibility.mode !== (form.kind === 'ENMR_CONSTRUCTION' ? 'construction' : 'choice')
    || [form.kind, band ?? 'HIGH', form.role, canonicalHash(core)].join('-') !== formId
    || canonicalHash(manifest) !== formHash) fail('frozen form identity has changed')
  const ids = [...form.orderedItemIds, ...form.practiceItemIds]
  const rows = ids.map(id => byId.get(id) ?? fail('frozen form item is unavailable'))
  if (new Set(ids).size !== ids.length || new Set(rows.map(row => row.familyId)).size !== rows.length
    || Object.keys(form.sourceHashes).length !== rows.length
    || rows.some((row, index) => row.bankVersion !== form.bankVersion || row.mode !== form.eligibility.mode
      || row.stage !== (index < form.orderedItemIds.length ? 'FORMAL' : 'PRACTICE')
      || bindItem(row) !== form.sourceHashes[row.itemId])) fail('frozen form source identity has changed')
  const expectedAnchors = form.kind === 'ENMR_LINK' ? 3 : 0
  if (form.sharedAnchorIds.length !== expectedAnchors || new Set(form.sharedAnchorIds).size !== expectedAnchors
    || form.sharedAnchorIds.some(id => !form.orderedItemIds.includes(id))) fail('invalid shared anchor identity')
  const blueprint = matrixBlueprint(form.kind, band)
  const formal = rows.slice(0, form.orderedItemIds.length)
  if (form.practiceItemIds.length !== 3 || remainingCounts(blueprint, formal).some(count => count !== 0)
    || new Set(formal.map(item => item.ruleFamily)).size < blueprint.minimumFamilies) fail('frozen form blueprint mismatch')
  const optionCount = blueprint.optionCount
  if (Object.keys(form.optionsPermutation).length !== (optionCount > 0 ? rows.length : 0)) fail('invalid frozen options')
  const positions = Array<number>(optionCount).fill(0)
  for (const [index, row] of rows.entries()) {
    if (optionCount === 0) continue
    const options = form.optionsPermutation[row.itemId]
    if (!options || options.length !== optionCount || new Set(options).size !== options.length
      || options.some(option => !row.optionIds?.includes(option)) || typeof row.key !== 'string'
      || !options.includes(row.key)) fail('invalid frozen options')
    if (index < formal.length) positions[options.indexOf(row.key)]++
  }
  if (optionCount > 0 && Math.max(...positions) - Math.min(...positions) > 1) fail('unbalanced correct positions')
  return rows
}

/** Validate each frozen source before use or replay. Current review status only governs new forms. */
export function assertMatrixFormIntegrity(form: MatrixFixedForm, items: readonly MatrixFormBankItem[]): void {
  validatePinnedForm(form, validateBank(items, form.bankVersion))
}

function requireFixedPair(forms: readonly MatrixFixedForm[], byId: ReadonlyMap<string, MatrixFormBankItem>,
  band: MatrixAgeBand, use: MatrixFormUse) {
  const matching = forms.filter(form => form.kind === 'ENMR_FIXED' && form.eligibility.band === band && form.eligibility.use === use)
  if (matching.length !== 2 || !matching.some(form => form.role === 'A') || !matching.some(form => form.role === 'B')) {
    fail('the same-bank ENMR A/B forms must be supplied for ' + band)
  }
  const ids = matching.flatMap(form => [...form.orderedItemIds, ...form.practiceItemIds])
  if (new Set(ids.map(id => byId.get(id)?.familyId)).size !== ids.length) fail('supplied A/B templates overlap')
}

function linkForms(pool: readonly MatrixFormBankItem[], left: Blueprint, right: Blueprint) {
  const first = availableFor(pool, left)
  const rightIds = new Set(availableFor(pool, right).map(item => item.itemId))
  const groups = new Map<string, MatrixFormBankItem[]>()
  for (const item of first) {
    if (!rightIds.has(item.itemId)) continue
    const identity = item.ruleFamily + '/' + item.designLevel
    const group = groups.get(identity) ?? []
    if (group.length < 3) group.push(item)
    groups.set(identity, group)
  }
  const anchorGroups = [...groups.values()]
  const anchors: MatrixFormBankItem[] = []

  function* selectAnchors(index: number): Generator<MatrixFormBankItem[]> {
    if (anchors.length === 3) {
      yield [...anchors]
      return
    }
    const leftCounts = remainingCounts(left, anchors)
    const rightCounts = remainingCounts(right, anchors)
    for (let cursor = index; cursor < anchorGroups.length; cursor++) {
      const group = anchorGroups[cursor]
      const available = Math.min(3 - anchors.length, group.length, leftCounts[bucket(group[0], left)], rightCounts[bucket(group[0], right)])
      for (let take = 1; take <= available; take++) {
        anchors.push(...group.slice(0, take))
        yield* selectAnchors(cursor + 1)
        anchors.length -= take
      }
    }
  }

  for (const shared of selectAnchors(0)) {
    const pair = selectDisjointForms(pool, left, right, shared)
    if (pair) return { pair, shared }
  }
  return fail('insufficient eligible templates for independent 20% link forms')
}

/** Compile an immutable form offline. Candidate manifests do not authorize administration. */
export function compileMatrixFixedForms(input: CompileMatrixFormsInput): readonly MatrixFixedForm[] {
  const { protocol, items, use, bankVersion } = input
  const { kind } = protocol
  const date = new Date(input.generatedAt)
  if (!identity.test(bankVersion) || !input.seed.trim() || input.seed.length > 180 || !Number.isFinite(date.getTime())
    || date.toISOString() !== input.generatedAt || (use !== 'CANDIDATE' && use !== 'REVIEWED_PILOT')) fail('invalid compile identity')
  const byId = validateBank(items, bankVersion)
  const referenceForms = input.excludeForms ?? []
  const excluded = referenceForms.flatMap(form => validatePinnedForm(form, byId))
  const band = 'band' in protocol ? protocol.band : null
  if (band !== null && !bands.includes(band)) fail('invalid age band')
  if (kind === 'T07_FIXED' && use === 'REVIEWED_PILOT') requireFixedPair(referenceForms, byId, protocol.band, use)
  const mode = kind === 'ENMR_CONSTRUCTION' ? 'construction' : 'choice'
  const pool = withoutFamilies(byFamily(rank(items.filter(item => item.mode === mode && eligible(item, use)),
    input.seed + '/pool', item => item.itemId)), excluded)
  const formal = pool.filter(item => item.stage === 'FORMAL')
  let practicePool = pool.filter(item => item.stage === 'PRACTICE')

  function makeForm(blueprint: Blueprint, picked: readonly MatrixFormBankItem[], age: MatrixAgeBand | null,
    role: MatrixFixedForm['role'], shared: readonly MatrixFormBankItem[] = []) {
    const practice = availableFor(practicePool, blueprint).slice(0, 3)
    if (practice.length !== 3) fail('three independent eligible practice items are required')
    practicePool = withoutFamilies(practicePool, practice)
    return freezeForm(input, picked, practice, blueprint, age, role, shared)
  }

  if (kind === 'ENMR_LINK') {
    const [left, right] = protocol.bands
    if (!bands.includes(left) || bands.indexOf(right) !== bands.indexOf(left) + 1) fail('link requires two adjacent bands')
    requireFixedPair(referenceForms, byId, left, use)
    requireFixedPair(referenceForms, byId, right, use)
    const leftBlueprint = matrixBlueprint(kind, left)
    const rightBlueprint = matrixBlueprint(kind, right)
    const { pair: [leftForm, rightForm], shared } = linkForms(formal, leftBlueprint, rightBlueprint)
    return Object.freeze([makeForm(leftBlueprint, leftForm, left, 'A', shared), makeForm(rightBlueprint, rightForm, right, 'B', shared)])
  }

  const blueprint = matrixBlueprint(kind, band)
  if (kind === 'ENMR_FIXED') {
    const [formA, formB] = selectDisjointForms(formal, blueprint, blueprint)
      ?? fail('insufficient eligible templates for disjoint A/B difficulty quotas and rule coverage')
    return Object.freeze([makeForm(blueprint, formA, band, 'A'), makeForm(blueprint, formB, band, 'B')])
  }
  const picked = selectForm(formal, blueprint) ?? fail('insufficient eligible templates for form blueprint')
  return Object.freeze([makeForm(blueprint, picked, band, 'A')])
}
