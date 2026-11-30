import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { SpecialtyConfig } from './identity'
import type { SpecialtyBank } from './materials'
import { freezeWorkPlan } from './work-plans'
import { advanceWorkSteps, type WorkState } from './work-steps'

type WorkConfig = Extract<SpecialtyConfig, { task: 'G05' | 'G07' }>
import { workTranscript } from './transcripts'

const mismatch = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export function advanceWorkCheckpoint(db: CompositeCheckpointDb, input: {
  binding: ControlledSlotBinding; config: WorkConfig; seed: string; bank: SpecialtyBank
  action: ControlledStepCommand; expectedRevision: number; now: Date; confirmedSchoolProctor: boolean
}) {
  const plan = freezeWorkPlan(input.bank, input.config, input.seed)
  return advanceControlledCheckpoint<WorkState, ReturnType<typeof advanceWorkSteps>['view']>(db, {
    ...input,
    advance(stored, now) {
      const parsed = stored ? workTranscript.safeParse(stored) : undefined
      if (parsed && (!parsed.success || parsed.data.task !== input.config.task)) return mismatch()
      return advanceWorkSteps(input.bank, plan, parsed?.data.state, input.action, now, input.confirmedSchoolProctor)
    },
    serialize: state => ({ kind: 'STUDENT_DEVELOPMENT_WORK_V1', task: input.config.task, state }),
  })
}
