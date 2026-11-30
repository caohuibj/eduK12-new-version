import { CompositeCheckpointError, readCompositeCheckpoint, type CompositeCheckpointDb } from '../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { mathLearningConfigVersion, mathLearningTranscriptKind, type MathLearningConfig } from './learning-identity'
import { bindMathLearningMaterial } from './learning-materials'
import { advanceMathRestudy, isCurrentMathRestudyCard, MathRestudyFeedbackError, projectMathRestudyFeedback, type MathRestudyFeedbackOpened } from './restudy-steps'

export async function advanceMathRestudyCheckpoint(db: CompositeCheckpointDb, input: {
  config: MathLearningConfig; configVersion: string; seed: string; binding: ControlledSlotBinding
  action: ControlledStepCommand; expectedRevision: number; now: Date
}) {
  const { material, bindingHash } = bindMathLearningMaterial('ml_math_restudy', input.config)
  const { administrationTimeZone } = input.config
  if (!administrationTimeZone || mathLearningConfigVersion(input.config) !== input.configVersion || material.test_type !== 'ml_math_restudy')
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  try {
    type Response = ReturnType<typeof advanceMathRestudy>
    return await advanceControlledCheckpoint<Response['state'], Response['view']>(db, {
      ...input,
      advance: (stored, timestamp) => advanceMathRestudy(material, bindingHash, administrationTimeZone,
        input.action, stored?.state as Record<string, unknown> | undefined, timestamp),
      serialize: state => ({ kind: mathLearningTranscriptKind, taskId: material.module_id, state }),
    })
  } catch (error) {
    if (error instanceof CompositeCheckpointError && error.code === 'CHECKPOINT_LOCKED_UNIT_IMMUTABLE'
      && input.action.type === 'commit' && isFeedbackRequest(input.action.command))
      throw new MathRestudyFeedbackError('FEEDBACK_CLOSED')
    throw error
  }
}

function isFeedbackRequest(command: unknown) {
  return command && typeof command === 'object' && 'kind' in command && command.kind === 'viewFeedback'
}

/** Receipts contain only feedback coordinates. Work and replays both recheck the live feedback window. */
export async function readMathRestudyFeedback(db: CompositeCheckpointDb, binding: ControlledSlotBinding, config: MathLearningConfig,
  request: MathRestudyFeedbackOpened, now: Date) {
  const { material, bindingHash } = bindMathLearningMaterial('ml_math_restudy', config)
  const { slotKey, attemptId, attemptEpoch, publicationHash } = binding
  if (material.test_type !== 'ml_math_restudy' || !binding.allowedSlotKeys.has(slotKey) || now >= binding.expiresAt)
    throw new MathRestudyFeedbackError('FEEDBACK_UNAVAILABLE')
  const snapshot = await readCompositeCheckpoint(db, { attemptId, attemptEpoch, publicationHash, now })
  const raw = snapshot.envelope?.drafts[slotKey]?.state
  if (snapshot.envelope?.lockedUnits[slotKey] || !raw || typeof raw !== 'object' || !('bindingHash' in raw) || raw.bindingHash !== bindingHash)
    throw new MathRestudyFeedbackError('FEEDBACK_CLOSED')
  return projectMathRestudyFeedback(material, raw, request, now.getTime())
}

export async function assertCurrentMathRestudyCard(db: CompositeCheckpointDb, binding: ControlledSlotBinding, config: MathLearningConfig,
  token: string, now: Date) {
  const { material, bindingHash } = bindMathLearningMaterial('ml_math_restudy', config)
  const { slotKey, attemptId, attemptEpoch, publicationHash } = binding
  if (material.test_type !== 'ml_math_restudy' || !binding.allowedSlotKeys.has(slotKey) || now >= binding.expiresAt)
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const checkpoint = await readCompositeCheckpoint(db, { attemptId, attemptEpoch, publicationHash, now })
  const raw = checkpoint.envelope?.drafts[slotKey]?.state
  if (!raw || typeof raw !== 'object' || !('bindingHash' in raw) || raw.bindingHash !== bindingHash
    || !isCurrentMathRestudyCard(material, raw, token, now.getTime()))
    throw new StudentDevelopmentProtocolError('RESTART_REQUIRED')
}
