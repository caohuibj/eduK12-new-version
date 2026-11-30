import type { CompositeCheckpointDb } from '../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { mathLearningConfigVersion, mathLearningTranscriptKind, type MathLearningConfig } from './learning-identity'
import { bindMathLearningMaterial } from './learning-materials'
import { advanceMathReengagement } from './reengage-steps'

export async function advanceMathReengageCheckpoint(db: CompositeCheckpointDb, input: {
  config: MathLearningConfig; configVersion: string; seed: string; binding: ControlledSlotBinding
  action: ControlledStepCommand; expectedRevision: number; now: Date
}) {
  const { material, bindingHash } = bindMathLearningMaterial('ml_math_reengage', input.config)
  if (mathLearningConfigVersion(input.config) !== input.configVersion || material.test_type !== 'ml_math_reengage')
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  return advanceControlledCheckpoint(db, {
    ...input,
    advance: (stored, timestamp) => advanceMathReengagement(material, bindingHash, input.action, stored?.state as Record<string, unknown> | undefined, timestamp),
    serialize: state => ({ kind: mathLearningTranscriptKind, taskId: material.module_id, state }),
  })
}
