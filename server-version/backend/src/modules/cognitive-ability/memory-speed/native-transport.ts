import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import type { projectMemorySpeedStep } from './administration'
import {
  advanceControlledMemorySpeedState, controlledMemorySpeedCommandSchema, controlledMemorySpeedTranscriptSchema,
  type ControlledMemorySpeedCommand,
} from './checkpoint'
import { advanceChildAuditoryDigitState } from './compound'
import {
  assertNativeMemorySpeedBinding, nativeMemorySpeedAudioAssets, verifyNativeMemorySpeedEvidence,
  type ControlledMemorySpeedTask, type NativeMemorySpeedMaterial,
} from './native-material'
import { controlledChildAuditoryTranscriptSchema } from './native-transcript'
import { assertMemorySpeedPreflight, type MemorySpeedPreflight } from './protocol'
import { advanceNativeAssociationDelivery, nativeAssociationDeliveryTranscriptSchema } from './association-delivery'

const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')

function projectedAssets(material: NativeMemorySpeedMaterial, step: ReturnType<typeof projectMemorySpeedStep> | null) {
  if (!step || step.stage === 'wait') return {}
  const ids: string[] = []
  if ('assetId' in step) ids.push(step.assetId)
  if ('sampleAsset' in step) ids.push(step.cue, step.sampleAsset)
  if ('responsePool' in step) ids.push(...step.responsePool)
  if ('choices' in step) ids.push(step.cue, ...(step.choices ?? []).map(choice => choice.assetId))
  if ('legend' in step) ids.push(...(step.legend ?? []).map(pair => pair.symbol))
  if ('row' in step) ids.push(...step.row, ...step.targets)
  if ('cells' in step) ids.push(...step.cells, ...step.targets)
  if ('cues' in step) ids.push(...step.cues)
  return Object.fromEntries([...new Set(ids)].map(id => [id, material.assets[id]]))
}

/**
 * Preload only authorized audio tokens. No sequence order, answer key or private visual bank
 * is returned. The route must first resolve the frozen publication and current viewer access.
 */
export function prepareNativeMemorySpeedAssets(
  task: ControlledMemorySpeedTask, material: NativeMemorySpeedMaterial, binding: FrozenCognitiveAbilityBinding,
) {
  assertNativeMemorySpeedBinding(task, material, binding)
  verifyNativeMemorySpeedEvidence(material)
  return { audio: nativeMemorySpeedAudioAssets(material), deviceProfile: material.form.protocol.deviceProfile }
}

export function advanceNativeMemorySpeedCheckpoint(db: CompositeCheckpointDb, input: {
  task: ControlledMemorySpeedTask
  material: NativeMemorySpeedMaterial
  frozenBinding: FrozenCognitiveAbilityBinding
  binding: ControlledSlotBinding
  seed: string
  action: ControlledMemorySpeedCommand
  expectedRevision: number
  now: Date
  // The route supplies trusted self-check completion and obtains the examiner role from the active assignment.
  preflight: MemorySpeedPreflight
}) {
  const { task, material, frozenBinding } = input
  const action = controlledMemorySpeedCommandSchema.parse(input.action)
  assertNativeMemorySpeedBinding(task, material, frozenBinding)
  const validatePreflight = () => {
    verifyNativeMemorySpeedEvidence(material)
    assertMemorySpeedPreflight(material.form.protocol, input.preflight)
  }
  if (task === 'T24') return advanceControlledCheckpoint(db, {
    ...input, action,
    advance(stored, now) {
      if (!stored) validatePreflight()
      const prior = stored ? nativeAssociationDeliveryTranscriptSchema.parse(stored) : undefined
      if (prior && (prior.bindingHash !== frozenBinding.bindingHash || prior.formHash !== material.form.formHash)) throw mismatch()
      const next = advanceNativeAssociationDelivery({
        form: material.form, attemptId: input.binding.attemptId, now, action, previous: prior?.state,
      })
      return { state: next.state, view: { ...next.view, assets: projectedAssets(material, next.view.step) } }
    },
    serialize: state => ({
      kind: 'COGNITIVE_ABILITY_ASSOCIATION_DELIVERY_V1', bindingHash: frozenBinding.bindingHash, formHash: material.form.formHash, state,
    }),
  })
  const compound = material.compound
  if (compound) return advanceControlledCheckpoint(db, {
    ...input, action,
    advance(stored, now) {
      if (!stored) validatePreflight()
      const prior = stored ? controlledChildAuditoryTranscriptSchema.parse(stored) : undefined
      if (prior && (prior.bindingHash !== frozenBinding.bindingHash || prior.formHash !== compound.formHash)) throw mismatch()
      const next = advanceChildAuditoryDigitState(compound, prior?.state, prior && action.type === 'start' ? { type: 'refresh' } : action, now)
      return { state: next.state, view: { ...next.view, assets: projectedAssets(material, next.view.step) } }
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_CHILD_DIGITS_V1', bindingHash: frozenBinding.bindingHash, formHash: compound.formHash, state }),
  })
  return advanceControlledCheckpoint(db, {
    ...input, action,
    advance(stored, now) {
      if (!stored) validatePreflight()
      const prior = stored ? controlledMemorySpeedTranscriptSchema.parse(stored) : undefined
      if (prior && (prior.bindingHash !== frozenBinding.bindingHash || prior.formHash !== material.form.formHash)) throw mismatch()
      const next = advanceControlledMemorySpeedState(material.form, prior?.state, prior && action.type === 'start' ? { type: 'refresh' } : action, now)
      return { state: next.state, view: { ...next.view, taskId: material.form.protocol.taskId, sectionChanged: false,
        assets: projectedAssets(material, next.view.step) } }
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_MEMORY_SPEED_V1', bindingHash: frozenBinding.bindingHash, formHash: material.form.formHash, state }),
  })
}
