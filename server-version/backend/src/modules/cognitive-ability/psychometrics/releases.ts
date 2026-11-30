import { verify, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import { canonicalHash, canonicalJsonBytes, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import {
  cognitiveAbilityAssessorModes, cognitiveAbilityConfigIdentitySchema, cognitiveAbilityDeviceModes,
  cognitiveAbilityDigest, cognitiveAbilityEntryTypes, cognitiveAbilityVersionRefSchema, nativeProtocolRefSchema, type CognitiveAbilityVersionRef,
  type FrozenCognitiveAbilityBinding,
} from '../contract/freeze'
import {
  cognitiveAbilityAgeBandForMonths, cognitiveAbilityAgeBands, cognitiveAbilityDomains, cognitiveAbilityProductIds,
  cognitiveAbilityTaskIds,
} from '../contract/manifest'
import { validateGradedResponseItems } from './graded-response'
import { validate2plItems } from './irt'

const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)
const version = z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+$/).max(32)
const responseMode = z.enum(['choice', 'constructed'])
export const administrationSetting = z.enum(['INDIVIDUAL', 'GROUP'])
export type AdministrationSetting = z.infer<typeof administrationSetting>

const scope = z.object({
  productId: z.enum(cognitiveAbilityProductIds),
  batteryVersion: version,
  ageBand: z.enum(cognitiveAbilityAgeBands),
  minAgeMonthsInclusive: z.number().int().safe().min(48).nullable(),
  maxAgeMonthsExclusive: z.number().int().safe().min(49).nullable(),
  deviceMode: z.enum(cognitiveAbilityDeviceModes),
  assessorMode: z.enum(cognitiveAbilityAssessorModes).exclude(['DEMONSTRATION']),
  entryType: z.enum(cognitiveAbilityEntryTypes).exclude(['TRAINING']),
  setting: administrationSetting,
  locale: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,4}$/),
}).strict().refine(value => {
  const min = value.minAgeMonthsInclusive, max = value.maxAgeMonthsExclusive
  if (min === null) return max === null
  return cognitiveAbilityAgeBandForMonths(min) === value.ageBand &&
    (max === null ? value.ageBand === 'A7' : max > min && cognitiveAbilityAgeBandForMonths(max - 1) === value.ageBand)
}, 'Invalid population age window')

const provenance = z.object({
  source: z.literal('LOCAL_OBSERVED'),
  preregistrationHash: cognitiveAbilityDigest,
  datasetHash: cognitiveAbilityDigest,
  studyApprovalHash: cognitiveAbilityDigest,
  independentValidationHash: cognitiveAbilityDigest,
  rightsEvidenceHash: cognitiveAbilityDigest,
  methodReviewHash: cognitiveAbilityDigest,
  sampleN: z.number().int().positive(),
  minimumSampleN: z.number().int().positive(),
  reviewedAt: z.string().datetime(),
}).strict().refine(value => value.sampleN >= value.minimumSampleN, 'Preregistered sample minimum not reached')

const releaseIdentity = {
  schemaVersion: z.literal(1),
  key, version, scope, provenance,
}

const source = z.object({
  taskId: z.enum(cognitiveAbilityTaskIds),
  config: cognitiveAbilityConfigIdentitySchema,
  bankVersion: cognitiveAbilityVersionRefSchema,
  formVersion: cognitiveAbilityVersionRefSchema,
  protocolVersion: nativeProtocolRefSchema,
  rubricVersion: cognitiveAbilityVersionRefSchema.nullable(),
  reportVersion: cognitiveAbilityVersionRefSchema,
  rightsVersion: cognitiveAbilityVersionRefSchema,
}).strict()

export function cognitiveAbilityNormSource(binding: FrozenCognitiveAbilityBinding): z.infer<typeof source> {
  return {
    taskId: binding.taskId,
    config: binding.assignedConfigIdentity,
    bankVersion: binding.bankVersion,
    formVersion: binding.formVersion,
    protocolVersion: binding.protocolVersion,
    rubricVersion: binding.rubricVersion,
    reportVersion: binding.reportVersion,
    rightsVersion: binding.rightsVersion,
  }
}

const itemSupport = z.object({
  minimumDistinctResponses: z.number().int().positive(),
  minimumHoldoutResponses: z.number().int().positive(),
  calibrationResponses: z.number().int().positive(),
  tuningResponses: z.number().int().nonnegative(),
  heldOutResponses: z.number().int().positive(),
}).strict()

const item = z.object({
  itemId: key, familyId: key, contentGroup: key, a: z.number().positive(), b: z.number(), support: itemSupport,
}).strict()

function checkItemSupport(
  release: { provenance: { sampleN: number }; items: Array<{ support: z.infer<typeof itemSupport> }> },
  context: z.RefinementCtx,
): void {
  for (const [index, { support }] of release.items.entries()) {
    const total = support.calibrationResponses + support.tuningResponses + support.heldOutResponses
    if (total > release.provenance.sampleN || total < support.minimumDistinctResponses ||
      support.heldOutResponses < support.minimumHoldoutResponses) {
      context.addIssue({ code: 'custom', path: ['items', index, 'support'], message: 'Item did not meet preregistered independent sample support' })
    }
  }
}

const calibrationBinding = {
  ...releaseIdentity,
  kind: z.literal('CALIBRATION'),
  bankVersion: cognitiveAbilityVersionRefSchema,
  protocolVersion: nativeProtocolRefSchema,
  rightsVersion: cognitiveAbilityVersionRefSchema,
}
const binaryCalibrationSchema = z.object({
  ...calibrationBinding,
  taskId: z.enum(['R01', 'R02', 'T07']),
  mode: responseMode,
  model: z.enum(['2PL', 'RASCH']),
  items: z.array(item).min(1).max(2048),
}).strict().superRefine((release, context) => {
  const validMode = release.taskId === 'R02' ? release.mode === 'constructed' : release.mode === 'choice'
  const validProduct = release.taskId === 'T07' ? release.scope.productId === 'ECAB' : release.scope.productId === 'ENMR'
  if (!validMode || !validProduct || (release.model === 'RASCH' &&
    (release.mode !== 'constructed' || release.items.some(item => item.a !== 1)))) {
    context.addIssue({ code: 'custom', message: 'Calibration response format or model mismatch' })
  }
  checkItemSupport(release, context)
  try { validate2plItems(release.items) } catch {
    context.addIssue({ code: 'custom', message: 'Invalid calibrated item parameters' })
  }
})

const gradedCalibrationSchema = z.object({
  ...calibrationBinding,
  taskId: z.enum(cognitiveAbilityTaskIds).exclude(['T07', 'R01', 'R02', 'R03']),
  mode: z.literal('graded'),
  model: z.literal('GRM'),
  rubricVersion: cognitiveAbilityVersionRefSchema,
  items: z.array(item.omit({ b: true }).extend({
    thresholds: z.array(z.number()).min(2).max(20),
  })).min(1).max(2048),
}).strict().superRefine((release, context) => {
  if (release.scope.productId !== 'ECAB') context.addIssue({ code: 'custom', message: 'Invalid graded calibration product' })
  checkItemSupport(release, context)
  try { validateGradedResponseItems(release.items) } catch {
    context.addIssue({ code: 'custom', message: 'Invalid graded item parameters' })
  }
})

const calibrationSchema = z.discriminatedUnion('model', [binaryCalibrationSchema, gradedCalibrationSchema])

const percentile = z.object({
  lower: z.number().min(0).max(100),
  upper: z.number().min(0).max(100),
}).strict().refine(value => value.lower <= value.upper, 'Invalid percentile range')
const percentilePoint = z.object({ z: z.number(), percentile }).strict()
const reliability = z.number().min(0).max(1).nullable()
const indicatorId = z.enum([...cognitiveAbilityTaskIds, 'T12_T13'])
export type NormIndicatorId = z.infer<typeof indicatorId>

const normMapping = z.object({
  sourceScore: z.number(),
  z: z.number(),
  percentile: percentile.nullable(),
}).strict()
const auditoryPairMapping = z.object({
  forwardScore: z.number().int().nonnegative(),
  backwardScore: z.number().int().nonnegative(),
  z: z.number(),
  percentile: percentile.nullable(),
}).strict()
const scoreDoesNotDecrease = (earlier: z.infer<typeof normMapping> | z.infer<typeof auditoryPairMapping>,
  later: z.infer<typeof normMapping> | z.infer<typeof auditoryPairMapping>) =>
  earlier.z <= later.z && (!earlier.percentile || !later.percentile ||
    (earlier.percentile.lower <= later.percentile.lower && earlier.percentile.upper <= later.percentile.upper))

const indicatorBase = {
  indicatorId,
  sources: z.array(source).length(1),
  calibrationVersion: cognitiveAbilityVersionRefSchema.nullable(),
  reliability,
}
const scalarIndicator = z.object({
  ...indicatorBase,
  scoreType: z.enum(['raw', 'theta']),
  interpolation: z.enum(['none', 'linear']),
  mapping: z.array(normMapping).min(2).max(5000),
}).strict().superRefine((value, context) => {
  const [bound] = value.sources
  if (!bound || value.indicatorId === 'T12_T13' || value.indicatorId !== bound.taskId || bound.config.testType === 'ecab_auditorydigitpair' ||
    (value.scoreType === 'theta' ? value.calibrationVersion === null : value.calibrationVersion !== null)) {
    context.addIssue({ code: 'custom', message: 'Norm measurement sources mismatch' })
  }
  let previousPercentile: z.infer<typeof percentile> | null = null
  for (let index = 0; index < value.mapping.length; index++) {
    const point = value.mapping[index], previous = value.mapping[index - 1]
    if ((previous && (!scoreDoesNotDecrease(previous, point) || point.sourceScore <= previous.sourceScore
        || !Number.isFinite(point.sourceScore - previous.sourceScore) || !Number.isFinite(point.z - previous.z))) ||
      (point.percentile && previousPercentile && (point.percentile.lower < previousPercentile.lower ||
        point.percentile.upper < previousPercentile.upper))) {
      context.addIssue({ code: 'custom', message: 'Norm mapping must be finite and monotonic' })
    }
    previousPercentile = point.percentile ?? previousPercentile
  }
})

const auditoryPairIndicator = z.object({
  ...indicatorBase,
  indicatorId: z.literal('T12_T13'),
  scoreType: z.literal('paired_raw'),
  formTrialCounts: z.object({ forward: z.number().int().positive(), backward: z.number().int().positive() }).strict(),
  calibrationVersion: z.null(),
  interpolation: z.literal('none'),
  mapping: z.array(auditoryPairMapping).min(2).max(1024),
}).strict().superRefine((value, context) => {
  const [bound] = value.sources
  if (!bound || bound.taskId !== 'T12' || bound.config.testType !== 'ecab_auditorydigitpair') {
    context.addIssue({ code: 'custom', message: 'The child auditory joint score requires the exact paired protocol' })
  }
  const cells = new Set<string>()
  for (const [index, cell] of value.mapping.entries()) {
    if (cell.forwardScore > value.formTrialCounts.forward || cell.backwardScore > value.formTrialCounts.backward) {
      context.addIssue({ code: 'custom', message: 'Auditory joint-score cell exceeds its frozen section length' })
      return
    }
    const key = JSON.stringify([cell.forwardScore, cell.backwardScore])
    if (cells.has(key)) {
      context.addIssue({ code: 'custom', message: 'Auditory joint-score cells must be unique' })
      break
    }
    cells.add(key)
    for (const prior of value.mapping.slice(0, index)) {
      const ordered = prior.forwardScore <= cell.forwardScore && prior.backwardScore <= cell.backwardScore
      const reversed = cell.forwardScore <= prior.forwardScore && cell.backwardScore <= prior.backwardScore
      if ((ordered && !scoreDoesNotDecrease(prior, cell)) || (reversed && !scoreDoesNotDecrease(cell, prior))) {
        context.addIssue({ code: 'custom', message: 'Auditory joint-score map must be monotonic' })
        return
      }
    }
  }
})

const indicator = z.discriminatedUnion('scoreType', [scalarIndicator, auditoryPairIndicator])

const normSchema = z.object({
  ...releaseIdentity,
  kind: z.literal('NORM'),
  indicators: z.array(indicator).min(1).max(30),
}).strict().superRefine((release, context) => {
  const ids = release.indicators.map(row => row.indicatorId)
  const childBand = ['A1', 'A2', 'A3', 'A4'].includes(release.scope.ageBand)
  if (new Set(ids).size !== ids.length || (!childBand && ids.includes('T12_T13')) || ids.some(id => (release.scope.productId === 'ENMR') !== id.startsWith('R') || id === 'R03' ||
    (release.scope.productId === 'ECAB' && release.scope.ageBand === 'A0'))) {
    context.addIssue({ code: 'custom', message: 'Invalid or duplicate indicator for product' })
  }
})

const normalization = z.object({
  mean: z.number(),
  sd: z.number().positive(),
  reliability,
  percentileTable: z.array(percentilePoint).max(5000),
}).strict().superRefine((value, context) => {
  for (let i = 1; i < value.percentileTable.length; i++) {
    const point = value.percentileTable[i], previous = value.percentileTable[i - 1]
    if (!Number.isFinite(point.z - previous.z) || point.z <= previous.z || point.percentile.lower < previous.percentile.lower || point.percentile.upper < previous.percentile.upper) {
      context.addIssue({ code: 'custom', message: 'Reference distribution must be monotonic' })
    }
  }
})

const compositeSchema = z.object({
  ...releaseIdentity,
  kind: z.literal('COMPOSITE'),
  normVersion: cognitiveAbilityVersionRefSchema,
  domains: z.partialRecord(z.enum(cognitiveAbilityDomains), normalization),
  general: normalization.nullable(),
}).strict().superRefine((release, context) => {
  if (release.scope.productId !== 'ECAB' || release.scope.ageBand === 'A0' ||
    !Object.keys(release.domains).length ||
    (release.general !== null && Object.keys(release.domains).length !== cognitiveAbilityDomains.length)) {
    context.addIssue({ code: 'custom', message: 'Invalid composite scope or domain coverage' })
  }
})

type CalibrationRelease = z.infer<typeof calibrationSchema>
type NormRelease = z.infer<typeof normSchema>
type CompositeRelease = z.infer<typeof compositeSchema>
type Release = CalibrationRelease | NormRelease | CompositeRelease

const envelope = z.object({
  reviewerKeyId: key,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
  payload: z.unknown(),
}).strict()

export interface TrustedScientificReviewer {
  publicKey: KeyObject
  allowedKinds: readonly Release['kind'][]
}

type Approved<Payload extends Release> = Readonly<{
  payload: Readonly<Payload>
  ref: CognitiveAbilityVersionRef
}>
export type ApprovedCalibrationRelease = Approved<CalibrationRelease>
export type ApprovedNormRelease = Approved<NormRelease>
export type ApprovedCompositeRelease = Approved<CompositeRelease>
const verified = new WeakSet<object>()

/** The key comes from the operator's trusted reviewer registry. A signature
 * and all evidence references are required. No default key or fixture trust. */
function openRelease<Payload extends Release>(
  value: unknown, schema: z.ZodType<Payload>, trustedReviewers: ReadonlyMap<string, TrustedScientificReviewer>,
): Approved<Payload> | null {
  const outer = envelope.safeParse(value)
  if (!outer.success) return null
  const signed = outer.data
  const parsed = schema.safeParse(signed.payload)
  if (!parsed.success) return null
  const payload = parsed.data
  const reviewer = trustedReviewers.get(signed.reviewerKeyId)
  if (!reviewer || reviewer.publicKey.type !== 'public' || reviewer.publicKey.asymmetricKeyType !== 'ed25519' ||
    !reviewer.allowedKinds.includes(payload.kind)) return null

  const signature = Buffer.from(signed.signature, 'base64url')
  if (signature.length !== 64 || signature.toString('base64url') !== signed.signature ||
    !verify(null, scientificReviewSigningBytes(payload), reviewer.publicKey, signature)) return null

  const release = retainImmutableCanonicalValue({
    payload,
    ref: { key: payload.key, version: payload.version, sha256: canonicalHash(payload) },
  })
  verified.add(release)
  return release
}

export const scientificReviewSigningBytes = (payload: unknown): Buffer =>
  canonicalJsonBytes(['eduk12-cognitive-ability-scientific-review-v1', payload])

export const verifyCalibrationRelease = (value: unknown, reviewers: ReadonlyMap<string, TrustedScientificReviewer>) =>
  openRelease(value, calibrationSchema, reviewers)
export const verifyNormRelease = (value: unknown, reviewers: ReadonlyMap<string, TrustedScientificReviewer>) =>
  openRelease(value, normSchema, reviewers)
export const verifyCompositeRelease = (value: unknown, reviewers: ReadonlyMap<string, TrustedScientificReviewer>) =>
  openRelease(value, compositeSchema, reviewers)

export function isVerifiedAbilityRelease(value: Approved<Release> | null | undefined): value is Approved<Release> {
  return value !== null && value !== undefined && verified.has(value)
}

export function sameAbilityVersion(left: CognitiveAbilityVersionRef | null, right: CognitiveAbilityVersionRef | null): boolean {
  return left === right || (left !== null && right !== null &&
    left.key === right.key && left.version === right.version && left.sha256 === right.sha256)
}

export function scientificScopeMatches(
  expected: z.infer<typeof scope>, actual: FrozenCognitiveAbilityBinding, setting: AdministrationSetting,
): boolean {
  return actual.productId === expected.productId && actual.batteryVersion === expected.batteryVersion &&
    actual.ageBand === expected.ageBand && actual.deviceMode === expected.deviceMode && actual.assessorMode === expected.assessorMode &&
    actual.locale === expected.locale && actual.entryType === expected.entryType && setting === expected.setting &&
    (expected.minAgeMonthsInclusive === null || (actual.ageMonths !== null && actual.ageMonths >= expected.minAgeMonthsInclusive &&
      (expected.maxAgeMonthsExclusive === null || actual.ageMonths < expected.maxAgeMonthsExclusive)))
}

export function calibrationMatchesBinding(
  release: ApprovedCalibrationRelease, binding: FrozenCognitiveAbilityBinding, setting: AdministrationSetting,
): boolean {
  return isVerifiedAbilityRelease(release) && release.payload.kind === 'CALIBRATION' && sameAbilityVersion(binding.calibrationVersion, release.ref) &&
    release.payload.taskId === binding.taskId && scientificScopeMatches(release.payload.scope, binding, setting) &&
    sameAbilityVersion(release.payload.bankVersion, binding.bankVersion) &&
    sameAbilityVersion(release.payload.protocolVersion, binding.protocolVersion) &&
    sameAbilityVersion(release.payload.rightsVersion, binding.rightsVersion) &&
    (release.payload.model !== 'GRM' || sameAbilityVersion(release.payload.rubricVersion, binding.rubricVersion))
}
