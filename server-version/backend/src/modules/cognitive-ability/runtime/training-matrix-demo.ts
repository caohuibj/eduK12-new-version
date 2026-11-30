import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { canonicalJsonBytes, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { matrixCellHash, matrixGridHash, normalizeMatrixCell } from '../matrix/geometry'
import { matrixRuleFamilies, type MatrixCandidate } from '../matrix/generator'
import { matrixSolverVersion } from '../matrix/solver'
import { projectMatrixItem, scoreMatrixResponse } from '../matrix/runtime'
import { matrixControlledIdentities, matrixControlledVersion } from './matrix-material'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const id = z.string().guid()
const itemId = z.string().min(1).max(96).regex(/^[A-Za-z0-9_.:-]+$/)
const optionId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/)
const practiceCount = z.number().int().min(2).max(6)
export const trainingMatrixDemoConfigSchema = z.object({
  kind: z.literal('TRAINING_MATRIX_DEMO_V1'),
  practiceArchiveSha256: digest,
  practiceCount,
  report: z.object({ reportVersion: z.literal(matrixControlledVersion), referenceMode: z.literal('none') }).strict(),
}).strict()
export type TrainingMatrixDemoConfig = z.infer<typeof trainingMatrixDemoConfigSchema>

const index = z.number().int().min(0).max(5)
export const trainingMatrixDemoActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('view'), index }).strict(),
  z.object({ action: z.literal('answer'), index, itemId, optionId }).strict(),
])
export type TrainingMatrixDemoAction = z.infer<typeof trainingMatrixDemoActionSchema>

const signedPayload = z.object({
  schemaVersion: z.literal(1),
  decision: z.literal('APPROVED'),
  entry: z.literal('TRAINING'),
  purpose: z.literal('TRAINING_DEMO'),
  taskId: z.literal('R01'),
  profile: z.literal('experience'),
  configId: id,
  profileArtifactHash: digest,
  practiceArchiveSha256: digest,
  practiceCount,
  expertReviewSha256: digest,
  displayRightsReviewSha256: digest,
  validFrom: z.string().datetime(),
  expiresAt: z.string().datetime(),
}).strict()
const reviewSchema = z.object({
  payload: signedPayload,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
}).strict()
export const trainingMatrixDemoSigningBytes = (payload: unknown) =>
  canonicalJsonBytes({ domain: 'eduk12-training-matrix-demo-review-v1', payload: signedPayload.parse(payload) })

const rawCell = z.array(z.unknown()).max(6)
const candidateSchema = z.object({
  itemId: itemId.regex(/^ENMR-SEL-PRACTICE-F0[1-8]-L[12]-[0-9]{3}$/), familyId: itemId, bankVersion: itemId,
  stage: z.literal('PRACTICE'), mode: z.literal('choice'),
  reviewStatus: z.literal('APPROVED'), rightsStatus: z.literal('ALLOWED'), calibrationId: z.null(),
  gridSize: z.union([z.literal(2), z.literal(3)]),
  ruleFamily: z.enum(matrixRuleFamilies),
  sourceRule: z.array(z.string().min(1).max(120)).min(1).max(16),
  validationTrace: z.object({ solverVersion: z.literal(matrixSolverVersion), solutionCount: z.literal(1), completionHash: digest }).strict(),
  designLevel: z.union([z.literal(1), z.literal(2)]),
  grid: z.array(rawCell.nullable()).min(4).max(9), stimulusHash: digest,
  optionIds: z.array(optionId).min(3).max(6),
  key: optionId, options: z.array(z.object({ optionId, cell: rawCell }).strict()).min(3).max(6),
}).strict()
const archiveSchema = z.object({
  schemaVersion: z.literal(1),
  purpose: z.literal('TRAINING_DEMO'),
  items: z.array(candidateSchema).min(2).max(6),
}).strict()
type DemoPracticeItem = Extract<MatrixCandidate, { mode: 'choice' }>
type TrainingMatrixDemoReview = Readonly<{ items: readonly DemoPracticeItem[] }>
type Scope = { configId: string; profileArtifactHash: string; config: TrainingMatrixDemoConfig }

export class TrainingMatrixDemoUnavailable extends Error {
  constructor() { super('TRAINING_MATRIX_DEMO_UNAVAILABLE') }
}
const unavailable = (): never => { throw new TrainingMatrixDemoUnavailable() }

function parsePracticeArchive(bytes: Buffer, config: TrainingMatrixDemoConfig): TrainingMatrixDemoReview {
  if (createHash('sha256').update(bytes).digest('hex') !== config.practiceArchiveSha256) return unavailable()
  const { items } = archiveSchema.parse(JSON.parse(bytes.toString('utf8')))
  if (items.length !== config.practiceCount
    || new Set(items.map(item => item.itemId)).size !== items.length
    || new Set(items.map(item => item.familyId)).size !== items.length
    || new Set(items.map(item => item.stimulusHash)).size !== items.length) return unavailable()
  const normalized = items.map(item => {
    const grid = item.grid.map(cell => cell === null ? null : normalizeMatrixCell(cell))
    const options = item.options.map(option => ({ ...option, cell: normalizeMatrixCell(option.cell) }))
    if (grid.length !== item.gridSize ** 2 || grid.filter(cell => cell === null).length !== 1
      || matrixGridHash(grid) !== item.stimulusHash
      || new Set(item.optionIds).size !== item.optionIds.length || item.optionIds.length !== options.length
      || new Set(options.map(option => option.optionId)).size !== options.length
      || options.some(option => !item.optionIds.includes(option.optionId))
      || new Set(options.map(option => matrixCellHash(option.cell))).size !== options.length
      || !options.some(option => option.optionId === item.key && option.cell.length
        && matrixCellHash(option.cell) === item.validationTrace.completionHash)) return unavailable()
    return { ...item, grid, options } satisfies DemoPracticeItem
  })
  return retainImmutableCanonicalValue({ items: normalized })
}

export function requireReviewedTrainingMatrixDemo(input: {
  envelope: unknown
  archiveBytes: Buffer
  publicKey: KeyObject
  scope: Scope
  now: Date
}): TrainingMatrixDemoReview {
  try {
    const { publicKey, scope, now } = input
    const { payload, signature: rawSignature } = reviewSchema.parse(input.envelope)
    const signature = Buffer.from(rawSignature, 'base64url')
    if (publicKey.type !== 'public' || publicKey.asymmetricKeyType !== 'ed25519' || !Number.isFinite(now.getTime())
      || payload.configId !== scope.configId || payload.profileArtifactHash !== scope.profileArtifactHash
      || payload.practiceArchiveSha256 !== scope.config.practiceArchiveSha256 || payload.practiceCount !== scope.config.practiceCount
      || Date.parse(payload.validFrom) > now.getTime() || Date.parse(payload.expiresAt) <= now.getTime()
      || signature.length !== 64 || signature.toString('base64url') !== rawSignature
      || !verify(null, trainingMatrixDemoSigningBytes(payload), publicKey, signature)) return unavailable()
    return parsePracticeArchive(input.archiveBytes, scope.config)
  } catch (cause) {
    if (cause instanceof TrainingMatrixDemoUnavailable) throw cause
    return unavailable()
  }
}

async function readPrivateFile(directory: string, filename: string, maximumBytes: number) {
  const handle = await open(join(directory, filename), constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size < 1 || stat.size > maximumBytes) return unavailable()
    const buffer = Buffer.alloc(stat.size + 1)
    let size = 0
    while (size < buffer.length) {
      const result = await handle.read(buffer, size, buffer.length - size, size)
      if (!result.bytesRead) break
      size += result.bytesRead
    }
    if (size !== stat.size) return unavailable()
    return buffer.subarray(0, size)
  } finally { await handle.close() }
}

/** Reads only the reviewed practice archive; the formal bank loader is never called. */
export async function loadReviewedTrainingMatrixDemo(scope: Scope, now: Date): Promise<TrainingMatrixDemoReview> {
  const directory = process.env.COGNITIVE_ABILITY_PRIVATE_TRAINING_DEMO_DIR
  const spki = process.env.COGNITIVE_ABILITY_TRAINING_DEMO_REVIEW_PUBLIC_KEY
  if (!directory || !spki || !digest.safeParse(scope.profileArtifactHash).success) return unavailable()
  try {
    const config = trainingMatrixDemoConfigSchema.parse(scope.config)
    const [envelopeBytes, archiveBytes] = await Promise.all([
      readPrivateFile(directory, scope.profileArtifactHash + '.review.json', 32 * 1024),
      readPrivateFile(directory, config.practiceArchiveSha256 + '.practice.json', 128 * 1024),
    ])
    return requireReviewedTrainingMatrixDemo({ envelope: JSON.parse(envelopeBytes.toString('utf8')), archiveBytes,
      publicKey: createPublicKey(spki), scope: { ...scope, config }, now })
  } catch { return unavailable() }
}

export function buildTrainingMatrixDemoView(material: TrainingMatrixDemoReview, action: TrainingMatrixDemoAction) {
  const item = material.items[action.index]
  if (!item) return unavailable()
  let feedback: 'correct' | 'incorrect' | null = null
  if (action.action === 'answer') {
    try {
      feedback = scoreMatrixResponse(item, { itemId: action.itemId, optionId: action.optionId }, item.optionIds).correct
        ? 'correct' : 'incorrect'
    } catch { return unavailable() }
  }
  return {
    scope: 'TRAINING_DEMO' as const,
    title: matrixControlledIdentities.R01.name,
    index: action.index,
    practiceCount: material.items.length,
    item: projectMatrixItem(item),
    feedback,
  }
}
