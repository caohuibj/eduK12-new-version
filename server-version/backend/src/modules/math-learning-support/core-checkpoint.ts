import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../student-development/controlled-checkpoint'
import type { CompositeCheckpointDb } from '../assessment-runtime/composite-checkpoint.service'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { mathCoreConfigVersion, mathCoreTaskId, mathCoreTranscriptKind, type MathCoreConfig, type MathCoreTestType } from './core-identity'
import { bindMathCoreTask, loadMathCoreBank } from './core-materials'
import { advanceMathCore } from './core-steps'

export async function advanceMathCoreCheckpoint(db: CompositeCheckpointDb, input: {
  type: MathCoreTestType; config: MathCoreConfig; configVersion: string; seed: string; binding: ControlledSlotBinding
  action: ControlledStepCommand; expectedRevision: number; now: Date
}) {
  if (mathCoreConfigVersion(input.config) !== input.configVersion)
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const bank = loadMathCoreBank()
  const id = mathCoreTaskId(input.type, input.config)
  const frozen = bindMathCoreTask(id, input.config.band, input.config.form, bank)
  const task = bank.get(id)!
  return advanceControlledCheckpoint(db, {
    ...input,
    advance: (stored, timestamp) => advanceMathCore(task, frozen.bindingHash, input.action,
      stored?.state as Record<string, unknown> | undefined, timestamp, input.config.neutralReadAloud),
    serialize: state => ({ kind: mathCoreTranscriptKind, taskId: id, state }),
  })
}
