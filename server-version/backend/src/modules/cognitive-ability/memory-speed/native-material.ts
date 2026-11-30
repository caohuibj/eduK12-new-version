import { createHash, createPublicKey, verify } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { BoundedArtifactCache } from '../../assessment-runtime/bounded-artifact-cache'
import { canonicalHash, canonicalJsonBytes, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { compileChildAuditoryDigitForm, type ChildAuditoryDigitForm } from './compound'
import {
  assertMemorySpeedEvidence, compileMemorySpeedForm, type MemorySpeedForm, type VerifiedMemorySpeedEvidence,
} from './materials'
import { memorySpeedHashSchema, memorySpeedIdSchema, memorySpeedProtocolInputSchema } from './protocol'

export const memorySpeedControlledVersion = '1.0.0'
export const controlledMemorySpeedIdentities = {
  'T12-T13': { testType: 'ecab_auditorydigitpair', name: '儿童听觉数字广度', construct: '05.04' },
  T12: { testType: 'ecab_digitforward', name: '数字顺背', construct: '05.01' },
  T13: { testType: 'ecab_digitbackward', name: '数字倒背', construct: '05.04' },
  T14: { testType: 'ecab_digitsequence', name: '数字升序广度', construct: '05.04' },
  T15: { testType: 'ecab_letternumberreorder', name: '字母数字重排', construct: '05.04' },
  T16: { testType: 'ecab_runningdigits', name: '动态数字广度', construct: '05.05' },
  T17: { testType: 'ecab_visualsequence', name: '视觉序列广度', construct: '06.01' },
  T18: { testType: 'ecab_spatialintegration', name: '空间整合', construct: '05.02' },
  T19: { testType: 'ecab_symbolcoding', name: '连续符号编码', construct: '04.04' },
  T20: { testType: 'ecab_symbolsearch', name: '多目标符号搜索', construct: '04.03' },
  T21: { testType: 'ecab_cancellation', name: '视觉划消', construct: '03.03' },
  T22: { testType: 'ecab_quantitynaming', name: '数量快速命名', construct: '09.02' },
  T23: { testType: 'ecab_rapidnaming', name: '字词快速命名', construct: '09.02' },
  T24: { testType: 'ecab_symbolmeaninglink', name: '符号意义联结', construct: '06.02' },
} as const
export type ControlledMemorySpeedTask = keyof typeof controlledMemorySpeedIdentities

export function resolveControlledMemorySpeedTask(testType: string, engineVersion: string, scoringVersion: string) {
  if (engineVersion !== memorySpeedControlledVersion || scoringVersion !== memorySpeedControlledVersion) return undefined
  return (Object.keys(controlledMemorySpeedIdentities) as ControlledMemorySpeedTask[])
    .find(task => controlledMemorySpeedIdentities[task].testType === testType)
}

const digest = memorySpeedHashSchema
const id = memorySpeedIdSchema
const maxArchiveBytes = 12 * 1024 * 1024
const maxPerAssetBytes = 256 * 1024
const maxReviewerRegistryBytes = 64 * 1024
const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
const unavailable = () => new StudentDevelopmentProtocolError('MATERIAL_UNAVAILABLE')
const hash = (value: Buffer) => createHash('sha256').update(value).digest('hex')

export const controlledMemorySpeedConfigSchema = z.object({
  materialSha256: digest,
  formSha256: digest,
  originalFormHash: digest,
  plannedCount: z.number().int().min(1).max(500),
  report: z.object({ reportVersion: z.literal(memorySpeedControlledVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type ControlledMemorySpeedConfig = z.infer<typeof controlledMemorySpeedConfigSchema>

const encodedAsset = z.object({
  id, kind: z.enum(['image', 'audio']),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'audio/wav', 'audio/ogg']),
  contents: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(Math.ceil(maxPerAssetBytes / 3) * 4),
  sha256: digest,
  label: z.string().max(120).optional(),
}).strict()
const textAsset = z.object({ id, kind: z.literal('text'), contents: z.string().min(1).max(150), sha256: digest }).strict()
const rawForm = z.object({
  bankVersion: id, formVersion: id, protocol: memorySpeedProtocolInputSchema,
  practice: z.array(z.unknown()).min(2).max(6), items: z.array(z.unknown()).min(1).max(500),
  audioManifest: z.unknown().optional(), deviceTiming: z.unknown().optional(), codingMapping: z.unknown().optional(),
}).strict()
const evidenceKind = z.enum(['AUDIO', 'DEVICE_TIMING'])
const signedReviewPayload = z.object({
  schemaVersion: z.literal(1), verdict: z.literal('APPROVED'), kind: evidenceKind,
  reviewerId: id, subjectSha256: digest, reportSha256: digest,
}).strict()
const signedReview = z.object({ reviewerKeyId: id, signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
  payload: signedReviewPayload }).strict()
const reviewerRegistry = z.array(z.object({
  keyId: id, reviewerId: id, kinds: z.array(evidenceKind).min(1).max(2), spkiPem: z.string().min(1).max(250),
}).strict()).min(1).max(50)
export const memorySpeedReviewSigningBytes = (payload: unknown) =>
  canonicalJsonBytes(['eduK12-memory-speed-review-v1', signedReviewPayload.parse(payload)])

const archiveSchema = z.object({
  schemaVersion: z.literal(1), deviceMode: z.enum(['DESKTOP', 'TABLET', 'PHONE', 'PHYSICAL']),
  forms: z.array(rawForm).min(1).max(2),
  assets: z.array(z.union([encodedAsset, textAsset])).max(560),
  signedReviews: z.array(signedReview).max(20),
}).strict()
type PrivateArchive = z.infer<typeof archiveSchema>

export type NativeMemorySpeedAsset = { kind: 'text'; text: string }
  | { kind: 'image'; url: string; label?: string }
  | { kind: 'audio'; url: string }
export type NativeMemorySpeedMaterial = Readonly<{
  config: ControlledMemorySpeedConfig
  form: MemorySpeedForm
  compound: ChildAuditoryDigitForm | null
  deviceMode: PrivateArchive['deviceMode']
  bankSha256: string
  assets: Readonly<Record<string, NativeMemorySpeedAsset>>
  signedReviews: PrivateArchive['signedReviews']
}>

const cache = new BoundedArtifactCache<NativeMemorySpeedMaterial>(20, 48 * 1024 * 1024)
function readBoundedFile(path: string, maxBytes: number, sha256?: string) {
  let fd: number | undefined
  try {
    fd = openSync(path, 'r')
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes) throw unavailable()
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, offset)
      if (!count) throw mismatch()
      offset += count
    }
    if (readSync(fd, Buffer.alloc(1), 0, 1, offset) || (sha256 && hash(bytes) !== sha256)) throw mismatch()
    return bytes
  } catch (cause) {
    if (cause instanceof StudentDevelopmentProtocolError) throw cause
    throw unavailable()
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function collectAssetRequirements(forms: readonly MemorySpeedForm[]) {
  const requirements = new Map<string, { audio: boolean; sha256?: string }>()
  const visual = (id: string) => {
    if (requirements.get(id)?.audio) throw mismatch()
    requirements.set(id, { audio: false })
  }
  for (const form of forms) {
    for (const asset of form.audioManifest?.assets ?? []) {
      const prior = requirements.get(asset.assetId)
      if (prior && (!prior.audio || prior.sha256 !== asset.sha256)) throw mismatch()
      requirements.set(asset.assetId, { audio: true, sha256: asset.sha256 })
    }
    for (const pair of form.codingMapping ?? []) visual(pair.symbol)
    for (const item of [...form.practice, ...form.items]) {
      switch (item.kind) {
        case 'visual-sequence':
          item.responsePool.forEach(visual)
          break
        case 'search':
          item.targets.forEach(visual)
          item.row.forEach(visual)
          break
        case 'cancellation':
          item.targets.forEach(visual)
          item.cells.forEach(visual)
          break
        case 'naming':
          item.cells.forEach(cell => visual(cell.cueId))
          break
        case 'association':
          visual(item.cue)
          visual(item.meaningAssetId)
          item.recognitionChoices.forEach(choice => visual(choice.assetId))
          item.recallChoices?.forEach(choice => visual(choice.assetId))
          break
      }
    }
  }
  return requirements
}

function indexAssets(forms: readonly MemorySpeedForm[], source: PrivateArchive['assets']) {
  const required = collectAssetRequirements(forms)
  if (new Set(source.map(asset => asset.id)).size !== source.length || source.length !== required.size) throw mismatch()
  return Object.fromEntries(source.map(asset => {
    const requirement = required.get(asset.id)
    if (!requirement || requirement.audio !== (asset.kind === 'audio')
      || (requirement.audio && asset.sha256 !== requirement.sha256)) throw mismatch()
    if (asset.kind === 'text') {
      if (hash(Buffer.from(asset.contents, 'utf8')) !== asset.sha256) throw mismatch()
      return [asset.id, { kind: 'text', text: asset.contents } satisfies NativeMemorySpeedAsset]
    }
    const bytes = Buffer.from(asset.contents, 'base64')
    if (bytes.length > maxPerAssetBytes || bytes.toString('base64') !== asset.contents || hash(bytes) !== asset.sha256
      || !asset.mimeType.startsWith(asset.kind + '/')) throw mismatch()
    const url = 'data:' + asset.mimeType + ';base64,' + asset.contents
    return [asset.id, asset.kind === 'audio' ? { kind: 'audio', url } : { kind: 'image', url, ...(asset.label ? { label: asset.label } : {}) }]
  }))
}

/** The archive lives outside the repository and is opened only by its frozen content digest. */
export function loadControlledMemorySpeedMaterial(task: ControlledMemorySpeedTask, rawConfig: unknown): NativeMemorySpeedMaterial {
  const config = controlledMemorySpeedConfigSchema.parse(rawConfig)
  const directory = process.env.COGNITIVE_ABILITY_PRIVATE_MEMORY_DIR
  if (!directory) throw unavailable()
  const cacheKey = canonicalHash([directory, task, config])
  const existing = cache.get(cacheKey)
  if (existing) return existing
  const archiveBytes = readBoundedFile(join(directory, config.materialSha256 + '.json'), maxArchiveBytes, config.materialSha256)
  const archive = archiveSchema.parse(JSON.parse(archiveBytes.toString('utf8')))
  const forms = archive.forms.map(compileMemorySpeedForm)
  const form = forms[0]
  const compound = task === 'T12-T13' && forms.length === 2 ? compileChildAuditoryDigitForm(form, forms[1]) : null
  if ((task === 'T12-T13' ? !compound : forms.length !== 1 || form.protocol.taskId !== task)
    || (compound?.formHash ?? form.formHash) !== config.originalFormHash
    || forms.reduce((count, form) => count + form.items.length, 0) !== config.plannedCount) throw mismatch()
  const bankSha256 = canonicalHash({ formHashes: forms.map(form => form.formHash),
    assets: archive.assets.map(({ id, sha256 }) => ({ id, sha256 })).sort((left, right) => left.id < right.id ? -1 : 1) })
  const material = retainImmutableCanonicalValue({ config, form, compound, bankSha256, deviceMode: archive.deviceMode,
    assets: indexAssets(forms, archive.assets), signedReviews: archive.signedReviews })
  cache.set(cacheKey, material, archiveBytes.length * 2)
  return material
}

function parts(material: NativeMemorySpeedMaterial) {
  return material.compound ? [material.form, material.compound.backward] : [material.form]
}

export function assertNativeMemorySpeedBinding(task: ControlledMemorySpeedTask, material: NativeMemorySpeedMaterial, binding: FrozenCognitiveAbilityBinding) {
  const form = material.form
  const ordered = binding.permutation.map(position => binding.itemIds[position])
  const expectedIds = parts(material).flatMap(form => form.items.map(item => item.itemId))
  const practiceIds = parts(material).flatMap(form => form.practice.map(item => item.itemId))
  if (binding.taskId !== (task === 'T12-T13' ? 'T12' : task)
    || binding.assignedConfigIdentity.testType !== controlledMemorySpeedIdentities[task].testType
    || binding.assignedConfigIdentity.engineVersion !== memorySpeedControlledVersion
    || binding.assignedConfigIdentity.scoringVersion !== memorySpeedControlledVersion
    || binding.deviceMode !== material.deviceMode || binding.ageBand !== form.protocol.ageBand
    || binding.bankVersion.key !== form.bankVersion || binding.bankVersion.sha256 !== material.bankSha256
    || binding.formVersion.key !== form.formVersion || binding.formVersion.sha256 !== material.config.formSha256
    || (form.protocol.runRequirements.supervised && binding.assessorMode !== 'EXAMINER')
    || canonicalHash(ordered) !== canonicalHash(expectedIds) || canonicalHash(binding.practiceItemIds) !== canonicalHash(practiceIds)) throw mismatch()
}

/** The verifier reads an operator-owned trust registry, never keys supplied by participants or the archive. */
export function verifyNativeMemorySpeedEvidence(material: NativeMemorySpeedMaterial): readonly VerifiedMemorySpeedEvidence[] {
  const registryPath = process.env.COGNITIVE_ABILITY_MEMORY_REVIEWER_REGISTRY
  if (!registryPath) throw unavailable()
  const registry = reviewerRegistry.parse(JSON.parse(readBoundedFile(registryPath, maxReviewerRegistryBytes).toString('utf8')))
  const keys = new Map(registry.map(reviewer => {
    const key = createPublicKey(reviewer.spkiPem)
    if (key.asymmetricKeyType !== 'ed25519') throw mismatch()
    return [reviewer.keyId, { ...reviewer, key, fingerprint: hash(key.export({ type: 'spki', format: 'der' })) }]
  }))
  if (keys.size !== registry.length || new Set([...keys.values()].map(row => row.fingerprint)).size !== keys.size) throw mismatch()
  const evidence = material.signedReviews.map(review => {
    const key = keys.get(review.reviewerKeyId)
    const signature = Buffer.from(review.signature, 'base64url')
    if (!key || key.reviewerId !== review.payload.reviewerId || !key.kinds.includes(review.payload.kind)
      || signature.length !== 64 || signature.toString('base64url') !== review.signature
      || !verify(null, memorySpeedReviewSigningBytes(review.payload), key.key, signature)) throw mismatch()
    return { kind: review.payload.kind, reviewerId: review.payload.reviewerId, subjectSha256: review.payload.subjectSha256,
      evidenceSha256: canonicalHash(review) }
  })
  for (const form of parts(material)) assertMemorySpeedEvidence(form, evidence)
  return evidence
}

export function nativeMemorySpeedAudioAssets(material: NativeMemorySpeedMaterial) {
  return Object.entries(material.assets).flatMap(([assetId, asset]) => asset.kind === 'audio' ? [{ assetId, url: asset.url }] : [])
}
