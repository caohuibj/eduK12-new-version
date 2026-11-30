import { randomInt } from 'node:crypto'
import { z } from 'zod'
import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { decryptCompactField, encryptCompactField } from '../../assessment-runtime/compact-field-codec'
import type { ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { controlledMemorySpeedCommandSchema, supportsControlledMemorySpeed } from './checkpoint'
import {
  assertNativeMemorySpeedBinding, type ControlledMemorySpeedTask, type NativeMemorySpeedMaterial,
} from './native-material'
import { advanceNativeMemorySpeedCheckpoint, prepareNativeMemorySpeedAssets } from './native-transport'
import { supportsNativeAssociationDelivery } from './association-delivery'

const selfCheckSchema = z.object({
  assetsReady: z.boolean(),
  visualReady: z.boolean(),
  audioAnswer: z.number().int().min(0).max(9).optional(),
}).strict()

const [_start, refresh, present, commit] = controlledMemorySpeedCommandSchema.options
export const nativeMemorySpeedHttpActionSchema = z.union([
  z.object({ type: z.literal('prepare') }).strict(),
  z.object({ type: z.literal('start'), checkToken: z.string().min(1).max(4096), selfCheck: selfCheckSchema }).strict(),
  refresh, present, commit,
])
export type NativeMemorySpeedHttpAction = z.input<typeof nativeMemorySpeedHttpActionSchema>

const tokenScope = z.object({
  kind: z.literal('ECAB_MEMORY_PREFLIGHT_V1'),
  attemptId: z.string(),
  attemptEpoch: z.number().int().positive(),
  publicationHash: z.string(),
  slotKey: z.string(),
  formHash: z.string(),
  expiresAtMs: z.number().int().nonnegative(),
  expectedDigit: z.number().int().min(0).max(9).nullable(),
}).strict()

const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
const deviation = () => new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
const tokenByteLimit = 2048

function preflightScope(binding: ControlledSlotBinding, material: NativeMemorySpeedMaterial) {
  return {
    kind: 'ECAB_MEMORY_PREFLIGHT_V1' as const, attemptId: binding.attemptId, attemptEpoch: binding.attemptEpoch,
    publicationHash: binding.publicationHash, slotKey: binding.slotKey, formHash: material.config.originalFormHash,
  }
}

/** Call only inside the adapter's authorized whole-attempt transaction. Role and
 * coursework eligibility come from stored grants. Browser answers are self-check observations. */
export function executeNativeMemorySpeedHttpAction(db: CompositeCheckpointDb, input: {
  task: ControlledMemorySpeedTask
  material: NativeMemorySpeedMaterial
  frozenBinding: FrozenCognitiveAbilityBinding
  binding: ControlledSlotBinding
  seed: string
  action: unknown
  expectedRevision: number
  now: Date
  verifiedExaminer: boolean
  verifiedColorVision?: boolean
}) {
  const { task, material, frozenBinding, binding, expectedRevision, now, verifiedExaminer,
    verifiedColorVision = false } = input
  const verifiedLetterLiteracy = task === 'T15' && frozenBinding.letterLiteracyEvidenceSha256 !== undefined
  assertNativeMemorySpeedBinding(task, material, frozenBinding)
  const action = nativeMemorySpeedHttpActionSchema.parse(input.action)
  const { protocol } = material.form
  const { runRequirements } = protocol
  if (!binding.allowedSlotKeys.has(binding.slotKey) || !Number.isSafeInteger(now.getTime()) || now >= binding.expiresAt
    || !['SCHOOL', 'TEACHER'].includes(frozenBinding.entryType)
    || !(supportsControlledMemorySpeed(material.form) || supportsNativeAssociationDelivery(material.form))
    || (frozenBinding.deviceMode === 'PHONE' && ['T19', 'T20', 'T21'].includes(task))
    || (frozenBinding.assessorMode === 'EXAMINER' && (!verifiedExaminer || frozenBinding.entryType !== 'SCHOOL'))
    || (frozenBinding.assessorMode !== 'EXAMINER' && (frozenBinding.assessorMode !== 'SELF' || runRequirements.supervised))
    || (runRequirements.letterLiteracy && !verifiedLetterLiteracy)
    || (runRequirements.colorVision && !verifiedColorVision)) throw mismatch()

  const scope = preflightScope(binding, material)
  const deviceProfile = protocol.deviceProfile
  if (action.type === 'prepare') {
    const { audio } = prepareNativeMemorySpeedAssets(task, material, frozenBinding)
    const digits = material.form.audioManifest?.assets.filter(asset => typeof asset.token === 'number') ?? []
    if (runRequirements.audio && digits.length < 2) throw mismatch()
    const challenge = digits.length ? digits[randomInt(digits.length)] : null
    const checkToken = encryptCompactField({
      ...scope, expiresAtMs: Math.min(binding.expiresAt.getTime(), now.getTime() + 10 * 60_000),
      expectedDigit: challenge?.token ?? null,
    }, tokenByteLimit)
    return Promise.resolve({
      revision: expectedRevision, status: 'PRECHECK' as const, view: {
        checkToken, audio, checkClipAssetId: challenge?.assetId ?? null,
        requireVisualCheck: runRequirements.visualRecognition,
      },
    })
  }
  if (action.type === 'start') {
    let proof: z.infer<typeof tokenScope>
    try { proof = tokenScope.parse(decryptCompactField(action.checkToken, tokenByteLimit)) }
    catch { throw deviation() }
    if (proof.kind !== scope.kind || proof.attemptId !== scope.attemptId || proof.attemptEpoch !== scope.attemptEpoch
      || proof.publicationHash !== scope.publicationHash || proof.slotKey !== scope.slotKey || proof.formHash !== scope.formHash
      || proof.expiresAtMs <= now.getTime() || !action.selfCheck.assetsReady
      || (runRequirements.audio && (proof.expectedDigit === null || proof.expectedDigit !== action.selfCheck.audioAnswer))
      || (runRequirements.visualRecognition && !action.selfCheck.visualReady)) throw deviation()
    return advanceNativeMemorySpeedCheckpoint(db, { ...input, action: { type: 'start' }, preflight: {
      deviceProfile, examinerVerified: verifiedExaminer, assetsPreloaded: action.selfCheck.assetsReady,
      hearingAndVolumeCheckPassed: !runRequirements.audio || proof.expectedDigit !== null, visualRecognitionPassed: action.selfCheck.visualReady,
      letterLiteracyConfirmed: verifiedLetterLiteracy, colorVisionCheckPassed: verifiedColorVision,
    } })
  }
  return advanceNativeMemorySpeedCheckpoint(db, { ...input, action, preflight: {
    deviceProfile, examinerVerified: verifiedExaminer, assetsPreloaded: false,
    letterLiteracyConfirmed: verifiedLetterLiteracy, colorVisionCheckPassed: verifiedColorVision,
  } })
}
