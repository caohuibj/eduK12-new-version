import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding } from '../../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { FrozenCognitiveAbilityBinding } from '../contract/freeze'
import { advanceControlledReasoningState, storedReasoningCheckpointTranscript, type ReasoningStepCommand } from './checkpoint'
import { controlledReasoningForm, type ControlledReasoningMaterial, type ControlledReasoningTask } from './material'

const mismatch = () => new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')

export function advanceReasoningCheckpoint(db: CompositeCheckpointDb, input: {
  task: ControlledReasoningTask
  reasoningBinding: FrozenCognitiveAbilityBinding
  material: ControlledReasoningMaterial
  binding: ControlledSlotBinding
  seed: string
  action: ReasoningStepCommand
  expectedRevision: number
  now: Date
  verifiedExaminer: boolean
}) {
  const { task, material, reasoningBinding, action, verifiedExaminer } = input
  const form = controlledReasoningForm(task, material, reasoningBinding)
  return advanceControlledCheckpoint(db, {
    ...input,
    advance(stored, now) {
      const prior = stored ? storedReasoningCheckpointTranscript.parse(stored) : undefined
      if (prior && prior.bindingHash !== reasoningBinding.bindingHash) throw mismatch()
      return advanceControlledReasoningState(form, prior?.state, action, now, verifiedExaminer)
    },
    serialize: state => ({ kind: 'COGNITIVE_ABILITY_REASONING_V1', bindingHash: reasoningBinding.bindingHash, state }),
  })
}
