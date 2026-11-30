import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import {
  createMemorySpeedProtocol, memorySpeedError, memorySpeedHashSchema, memorySpeedIdSchema,
  type MemorySpeedProtocol, type MemorySpeedProtocolInput,
} from './protocol'

const token = memorySpeedIdSchema
const digit = z.number().int().min(0).max(9)
const letter = z.string().regex(/^[A-Z]$/)
const position = z.number().int().min(0).max(499)
const digitOrLetter = z.union([digit, letter])
const distinct = <T>(items: readonly T[]) => new Set(items).size === items.length
const base = {
  itemId: memorySpeedIdSchema,
  familyId: memorySpeedIdSchema,
  stimulusHash: memorySpeedHashSchema,
}
const namingCell = z.object({
  cueId: token,
  quantity: z.number().int().min(1).max(6).optional(),
}).strict()
const spatialRule = z.enum(['intersection', 'union', 'xor'])
const associationChoice = z.object({
  meaningId: token,
  assetId: token,
}).strict()

export const memorySpeedMaterialSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('digit-sequence'), sequence: z.array(digit).min(2).max(12), span: z.number().int().min(2).max(5).optional() }).strict(),
  z.object({ ...base, kind: z.literal('letter-number-sequence'), sequence: z.array(digitOrLetter).min(2).max(8) }).strict(),
  z.object({ ...base, kind: z.literal('visual-sequence'), sequence: z.array(token).min(2).max(8), responsePool: z.array(token).min(4).max(16) }).strict(),
  z.object({
    ...base, kind: z.literal('spatial-grid'), gridSize: z.union([z.literal(2), z.literal(3)]), rule: spatialRule,
    first: z.array(position).min(1).max(9), second: z.array(position).min(1).max(9),
    nonTargetsFirst: z.array(position).max(9).default([]), nonTargetsSecond: z.array(position).max(9).default([]),
  }).strict(),
  z.object({ ...base, kind: z.literal('coding'), cue: token }).strict(),
  z.object({ ...base, kind: z.literal('search'), targets: z.array(token).min(1).max(2), row: z.array(token).min(4).max(6) }).strict(),
  z.object({
    ...base, kind: z.literal('cancellation'), layout: z.enum(['regular', 'random']),
    columns: z.number().int().min(3).max(30), cells: z.array(token).min(4).max(500), targets: z.array(token).min(1).max(20),
  }).strict(),
  z.object({ ...base, kind: z.literal('naming'), cells: z.array(namingCell).min(20).max(50) }).strict(),
  z.object({
    ...base, kind: z.literal('association'), cue: token, meaningId: token, meaningAssetId: token,
    recognitionChoices: z.array(associationChoice).length(4), recallChoices: z.array(associationChoice).min(2).max(12).optional(),
  }).strict(),
])
export type MemorySpeedMaterial = z.infer<typeof memorySpeedMaterialSchema>
export type MemorySpeedMaterialOf<K extends MemorySpeedMaterial['kind']> = Extract<MemorySpeedMaterial, { kind: K }>
export type CodingMapping = ReadonlyArray<Readonly<{ digit: number; symbol: string }>>

// Evidence resolution and signature verification come from the trusted admission adapter.
const audioManifestSchema = z.object({
  locale: z.literal('cmn-Hans-CN'),
  version: memorySpeedIdSchema,
  sampleRateHz: z.number().int().min(16_000).max(96_000),
  normalizedLoudnessLufs: z.number().min(-35).max(-5),
  assets: z.array(z.object({
    token: digitOrLetter,
    assetId: token,
    sha256: memorySpeedHashSchema,
    durationMs: z.number().int().min(500).max(700),
  }).strict()).min(10).max(36),
  blindReviewEvidenceHashes: z.array(memorySpeedHashSchema).min(2).max(8),
}).strict()
export type MemorySpeedAudioManifest = z.infer<typeof audioManifestSchema>
const deviceTimingSchema = z.object({
  deviceProfile: memorySpeedIdSchema,
  evidenceSha256: memorySpeedHashSchema,
}).strict()
export type MemorySpeedDeviceTiming = z.infer<typeof deviceTimingSchema>

export type MemorySpeedForm = Readonly<{
  bankVersion: string
  formVersion: string
  protocol: MemorySpeedProtocol
  practice: readonly MemorySpeedMaterial[]
  items: readonly MemorySpeedMaterial[]
  audioManifest: MemorySpeedAudioManifest | null
  deviceTiming: MemorySpeedDeviceTiming | null
  codingMapping: CodingMapping | null
  formHash: string
}>
export type CompileMemorySpeedFormInput = {
  bankVersion: string
  formVersion: string
  protocol: MemorySpeedProtocolInput
  practice: readonly unknown[]
  items: readonly unknown[]
  audioManifest?: unknown
  deviceTiming?: unknown
  codingMapping?: unknown
}

const taskKinds = {
  T12: 'digit-sequence', T13: 'digit-sequence', T14: 'digit-sequence', T15: 'letter-number-sequence',
  T16: 'digit-sequence', T17: 'visual-sequence', T18: 'spatial-grid', T19: 'coding',
  T20: 'search', T21: 'cancellation', T22: 'naming', T23: 'naming', T24: 'association',
} as const satisfies Record<MemorySpeedProtocol['taskId'], MemorySpeedMaterial['kind']>

export function expectedSpatialPositions(item: MemorySpeedMaterialOf<'spatial-grid'>): number[] {
  const a = new Set(item.first)
  const b = new Set(item.second)
  if (item.rule === 'intersection') return [...a].filter(cell => b.has(cell)).sort((x, y) => x - y)
  if (item.rule === 'union') return [...new Set([...a, ...b])].sort((x, y) => x - y)
  return [...new Set([...a, ...b])].filter(cell => a.has(cell) !== b.has(cell)).sort((x, y) => x - y)
}

export function expectedSearchAnswer(item: MemorySpeedMaterialOf<'search'>): boolean {
  return item.row.some(symbol => item.targets.includes(symbol))
}

function validateMaterial(
  protocol: MemorySpeedProtocol,
  item: MemorySpeedMaterial,
  codingMapping: CodingMapping | null,
): void {
  const { taskId, mode, design } = protocol
  if (taskKinds[taskId] !== item.kind) memorySpeedError('Stimulus kind does not match frozen task')
  switch (item.kind) {
    case 'digit-sequence': {
      if (taskId === 'T16') {
        if (item.span === undefined || !design.runningSpans.includes(item.span)
          || item.sequence.length < Math.max(5, item.span + 2)
          || new Set(item.sequence.slice(-item.span)).size === 1) {
          memorySpeedError('Running digits sequence does not satisfy its frozen span')
        }
      } else if (item.span !== undefined || !design.fixedLengths.includes(item.sequence.length)) {
        memorySpeedError('Digit sequence length is outside the frozen protocol')
      }
      if (taskId === 'T14') {
        const sorted = [...item.sequence].sort((a, b) => a - b)
        if (item.sequence.every((value, index) => value === sorted[index])) {
          memorySpeedError('Ascending recall may not disclose the answer in the stimulus order')
        }
        // A length-two pair can only be presented descending if it is distinct.
        if (item.sequence.length > 2 && item.sequence.every((value, index) => value === sorted[sorted.length - index - 1])) {
          memorySpeedError('Ascending recall must not be solvable by reversal')
        }
      }
      if (taskId === 'T13' && item.sequence.every((value, index) => value === item.sequence[item.sequence.length - index - 1])) {
        memorySpeedError('Backward recall requires a distinguishable reverse order')
      }
      return
    }
    case 'letter-number-sequence': {
      const digits = item.sequence.filter(value => typeof value === 'number')
      const letters = item.sequence.filter(value => typeof value === 'string')
      if (!design.fixedLengths.includes(item.sequence.length) || !digits.length || !letters.length
        || Math.abs(digits.length - letters.length) > 1) {
        memorySpeedError('Mixed recall needs both token classes in balanced quantities')
      }
      return
    }
    case 'visual-sequence':
      if (!design.fixedLengths.includes(item.sequence.length) || !distinct(item.sequence)
        || !distinct(item.responsePool) || item.responsePool.length !== 2 * item.sequence.length
        || item.sequence.some(value => !item.responsePool.includes(value))) {
        memorySpeedError('Visual recall requires unique targets and an equally sized distractor pool')
      }
      return
    case 'spatial-grid':
      if (item.gridSize !== design.spatialGridSize || !design.rules.includes(item.rule)
        || !distinct([...item.first, ...item.nonTargetsFirst]) || !distinct([...item.second, ...item.nonTargetsSecond])
        || [...item.first, ...item.second, ...item.nonTargetsFirst, ...item.nonTargetsSecond].some(value => value >= item.gridSize ** 2)
        || expectedSpatialPositions(item).length === 0) {
        memorySpeedError('Spatial form has a bad rule, empty key, duplicate or out-of-grid cell')
      }
      return
    case 'coding':
      if (!codingMapping?.some(pair => (mode === 'symbol-to-digit' ? pair.symbol : String(pair.digit)) === item.cue)) {
        memorySpeedError('Coding cue has no frozen mapping')
      }
      return
    case 'search':
      if (!distinct(item.targets) || !distinct(item.row)) memorySpeedError('Search row or target contains repeated symbols')
      return
    case 'cancellation':
      if (item.cells.length % item.columns !== 0 || !distinct(item.targets) || item.targets.some(value => !item.cells.includes(value))
        || item.cells.every(value => item.targets.includes(value))) {
        memorySpeedError('Cancellation layout lacks distinct target and distractor opportunities')
      }
      return
    case 'naming':
      if (taskId === 'T22' ? item.cells.some(cell => cell.quantity === undefined)
        : item.cells.some(cell => cell.quantity !== undefined)) memorySpeedError('Naming stimulus does not match the material variant')
      return
    case 'association': {
      const choiceSets = [item.recognitionChoices, ...(item.recallChoices ? [item.recallChoices] : [])]
      if ((mode !== 'oral-meaning' && !item.recallChoices) || (mode === 'oral-meaning' && item.recallChoices)
        || choiceSets.some(choices => !distinct(choices.map(choice => choice.meaningId))
          || !distinct(choices.map(choice => choice.assetId))
          || !choices.some(choice => choice.meaningId === item.meaningId && choice.assetId === item.meaningAssetId))) {
        memorySpeedError('Association alternatives lack one unique, frozen target')
      }
      return
    }
  }
}

const mappingSchema = z.array(z.object({ digit, symbol: token }).strict()).min(6).max(9)
function validateFormal(
  protocol: MemorySpeedProtocol,
  items: MemorySpeedMaterial[],
  mapping: CodingMapping | null,
): void {
  const { taskId, design } = protocol
  if (design.formItems !== null && items.length !== design.formItems) {
    memorySpeedError('Formal form size differs from the age-specific frozen plan')
  }
  if (design.fixedLengths.length && design.trialsPerLength) {
    const lengths = design.fixedLengths.flatMap(length => Array<number>(design.trialsPerLength ?? 0).fill(length))
    const itemsByLength = items as MemorySpeedMaterialOf<'digit-sequence' | 'letter-number-sequence' | 'visual-sequence'>[]
    if (itemsByLength.some((item, index) => item.sequence.length !== lengths[index])
      || !distinct(itemsByLength.map(item => JSON.stringify(item.sequence)))) {
      memorySpeedError('Fixed span forms require distinct trials grouped in increasing sequence length')
    }
  }
  if (taskId === 'T14') {
    const digits = items as MemorySpeedMaterialOf<'digit-sequence'>[]
    if (digits.filter(item => !distinct(item.sequence)).length * 2 !== digits.length) {
      memorySpeedError('Ascending digit forms require equal repeated and non-repeated sequences')
    }
  }
  if (taskId === 'T16') {
    const digits = items as MemorySpeedMaterialOf<'digit-sequence'>[]
    for (const span of design.runningSpans) {
      const block = digits.filter(item => item.span === span)
      if (block.length !== 4 || !distinct(block.map(item => item.sequence.length))) {
        memorySpeedError('Running digits requires four different stimulus lengths per span')
      }
    }
    const spans = design.runningSpans.flatMap(span => [span, span, span, span])
    if (!distinct(digits.map(item => JSON.stringify(item.sequence))) || digits.some((item, index) => item.span !== spans[index])) {
      memorySpeedError('Running digits length is concealed within each fixed-span block')
    }
  }
  if (taskId === 'T18') {
    const grids = items as MemorySpeedMaterialOf<'spatial-grid'>[]
    const blockRules = grids.filter((item, index) => index === 0 || item.rule !== grids[index - 1].rule).map(item => item.rule)
    if (!distinct(blockRules) || !design.rules.every(rule => blockRules.includes(rule))) {
      memorySpeedError('Spatial conditions must be presented in distinct contiguous rule blocks')
    }
  }
  if (taskId === 'T19') {
    if (items.length < 120 || items.length > 500 || !mapping) memorySpeedError('Coding requires a mapping and at least 120 frozen prompts')
    const counts = new Map(mapping.map(pair => [protocol.mode === 'symbol-to-digit' ? pair.symbol : String(pair.digit), 0]))
    for (const item of items as MemorySpeedMaterialOf<'coding'>[]) {
      counts.set(item.cue, (counts.get(item.cue) ?? 0) + 1)
      const frequencies = [...counts.values()]
      if (Math.max(...frequencies) - Math.min(...frequencies) > 1) {
        memorySpeedError('Coding cue frequencies must remain balanced throughout the prefix')
      }
    }
  }
  if (taskId === 'T20') {
    const rows = items as MemorySpeedMaterialOf<'search'>[]
    if (rows.length < 100 || rows.length > 400 || rows.length % 10 !== 0) {
      memorySpeedError('Search requires at least 100 rows in complete blocks of ten')
    }
    for (let index = 0; index < rows.length; index += 10) {
      if (rows.slice(index, index + 10).filter(expectedSearchAnswer).length !== 5) {
        memorySpeedError('Every ten search rows must balance target presence')
      }
    }
  }
  if (taskId === 'T21') {
    const [first, second] = items as MemorySpeedMaterialOf<'cancellation'>[]
    const targetCount = (item: MemorySpeedMaterialOf<'cancellation'>) => item.cells.filter(value => item.targets.includes(value)).length
    if (first.layout === second.layout || first.cells.length !== second.cells.length || targetCount(first) !== targetCount(second)) {
      memorySpeedError('Cancellation requires matched target counts in one regular and one random layout')
    }
  }
  if (taskId === 'T22' || taskId === 'T23') {
    const sheets = items as MemorySpeedMaterialOf<'naming'>[]
    const [min, max] = design.sheetItems!
    if (sheets.some(sheet => sheet.cells.length < min || sheet.cells.length > max)
      || sheets[0].cells.length !== sheets[1].cells.length
      || JSON.stringify(sheets[0].cells) === JSON.stringify(sheets[1].cells)) {
      memorySpeedError('Rapid naming requires two distinct, size-matched sheets')
    }
    if (taskId === 'T23') {
      const sheetCounts = sheets.map(sheet => {
        const counts = new Map<string, number>()
        for (const cell of sheet.cells) counts.set(cell.cueId, (counts.get(cell.cueId) ?? 0) + 1)
        const frequencies = [...counts.values()]
        if (counts.size !== 5 || Math.max(...frequencies) - Math.min(...frequencies) > 1) {
          memorySpeedError('Literacy naming requires five balanced stimulus identities')
        }
        return counts
      })
      if ([...sheetCounts[0]].some(([cue, count]) => count !== sheetCounts[1].get(cue))) {
        memorySpeedError('Parallel naming sheets require matching stimulus frequencies')
      }
    }
  }
  if (taskId === 'T24') {
    const pairs = items as MemorySpeedMaterialOf<'association'>[]
    const [min, max] = design.sheetItems!
    if (pairs.length < min || pairs.length > max || !distinct(pairs.map(pair => pair.cue))
      || !distinct(pairs.map(pair => pair.meaningId))) {
      memorySpeedError('Association pairs must match the age blueprint with distinct symbols and meanings')
    }
  }
}

function freezeContent<T>(content: T): T {
  if (content !== null && typeof content === 'object' && !Object.isFrozen(content)) {
    for (const value of Object.values(content)) freezeContent(value)
    Object.freeze(content)
  }
  return content
}

/** Compile and validate private content offline; the START path consumes the resolved frozen form. */
export function compileMemorySpeedForm(input: CompileMemorySpeedFormInput): MemorySpeedForm {
  const bankVersion = memorySpeedIdSchema.parse(input.bankVersion)
  const formVersion = memorySpeedIdSchema.parse(input.formVersion)
  const protocol = createMemorySpeedProtocol(input.protocol)
  const practice = z.array(memorySpeedMaterialSchema).max(6).parse(input.practice)
  const items = z.array(memorySpeedMaterialSchema).min(1).max(500).parse(input.items)
  const [minPractice, maxPractice] = protocol.design.practiceItems
  if (practice.length < minPractice || practice.length > maxPractice) memorySpeedError('Independent practice does not meet the frozen protocol')
  const all = [...practice, ...items]
  if (!distinct(all.map(item => item.itemId)) || practice.some(item => items.some(formal =>
    item.familyId === formal.familyId || (formal.kind !== 'coding' && item.stimulusHash === formal.stimulusHash)))) {
    memorySpeedError('Practice and formal identities must be independent')
  }
  const codingMapping = input.codingMapping === undefined ? null : mappingSchema.parse(input.codingMapping)
  if (Boolean(codingMapping) !== (protocol.taskId === 'T19') || (codingMapping
    && (!distinct(codingMapping.map(pair => pair.digit)) || !distinct(codingMapping.map(pair => pair.symbol))))) {
    memorySpeedError('Coding requires a one-to-one frozen symbol mapping')
  }
  for (const item of all) validateMaterial(protocol, item, codingMapping)
  validateFormal(protocol, items, codingMapping)

  const audioManifest = input.audioManifest === undefined ? null : audioManifestSchema.parse(input.audioManifest)
  if (audioManifest && (!protocol.runRequirements.audio || !distinct(audioManifest.assets.map(asset => asset.token))
    || !distinct(audioManifest.assets.map(asset => asset.assetId)) || !distinct(audioManifest.blindReviewEvidenceHashes)
    || all.some(item => 'sequence' in item && item.sequence.some(value => !audioManifest.assets.some(asset => asset.token === value))))) {
    memorySpeedError('The audio bundle does not cover approved frozen stimuli without ambiguity')
  }
  const deviceTiming = input.deviceTiming === undefined ? null : deviceTimingSchema.parse(input.deviceTiming)
  if (deviceTiming && deviceTiming.deviceProfile !== protocol.deviceProfile) {
    memorySpeedError('Physical timing evidence belongs to another device profile')
  }
  const body = { bankVersion, formVersion, protocol, practice, items, audioManifest, deviceTiming, codingMapping }
  return freezeContent({ ...body, formHash: canonicalHash(body) })
}

export type VerifiedMemorySpeedEvidence = {
  kind: 'AUDIO' | 'DEVICE_TIMING'
  reviewerId: string
  evidenceSha256: string
  subjectSha256: string
}

/** Subjects are independent of the IDs of the signatures that review them. */
export function memorySpeedEvidenceSubjects(form: MemorySpeedForm) {
  const { taskId, mode, timing, deviceProfile, protocolVersion } = form.protocol
  const manifest = form.audioManifest
  return {
    timing: canonicalHash({ taskId, mode, timing, deviceProfile, protocolVersion }),
    audio: manifest ? canonicalHash({ locale: manifest.locale, version: manifest.version,
      sampleRateHz: manifest.sampleRateHz, normalizedLoudnessLufs: manifest.normalizedLoudnessLufs, assets: manifest.assets }) : null,
  }
}

/** The platform verifies signatures and reviewer grants before the caller provides these records. */
export function assertMemorySpeedEvidence(form: MemorySpeedForm, verified: readonly VerifiedMemorySpeedEvidence[]): void {
  const subjects = memorySpeedEvidenceSubjects(form)
  if (form.protocol.runRequirements.timingEvidence && (!form.deviceTiming || !verified.some(row =>
    row.kind === 'DEVICE_TIMING' && row.evidenceSha256 === form.deviceTiming!.evidenceSha256 && row.subjectSha256 === subjects.timing))) {
    memorySpeedError('Verified physical timing evidence is required for this device profile')
  }
  if (form.protocol.runRequirements.audio) {
    const reviews = form.audioManifest?.blindReviewEvidenceHashes.map(hash => verified.find(row =>
      row.kind === 'AUDIO' && row.evidenceSha256 === hash && row.subjectSha256 === subjects.audio))
    if (!reviews || reviews.some(row => !row) || new Set(reviews.map(row => row?.reviewerId)).size < 2) {
      memorySpeedError('Verified blind review of the frozen Mandarin audio bundle is required')
    }
  }
}
