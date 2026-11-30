import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { ScienceConfig } from './identity'
import type { SpecialtyBank } from './materials'
import { freezeSciencePlan } from './objective-plans'
import { advanceScienceSteps, type ScienceState } from './science-steps'
import { scienceTranscript } from './transcripts'

const mismatch = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export function advanceScienceCheckpoint(db: CompositeCheckpointDb, input: {
  binding: ControlledSlotBinding; config: ScienceConfig; seed: string; bank: SpecialtyBank
  action: ControlledStepCommand; expectedRevision: number; now: Date
}) {
  const plan = freezeSciencePlan(input.bank, input.config, input.seed)
  return advanceControlledCheckpoint<ScienceState, ReturnType<typeof advanceScienceSteps>['view']>(db, {
    ...input,
    advance(stored, now) {
      const parsed = stored ? scienceTranscript.safeParse(stored) : undefined
      if (parsed && !parsed.success) return mismatch()
      return advanceScienceSteps(input.bank, plan, parsed?.data.state, input.action, now)
    },
    serialize: state => ({ kind: 'STUDENT_DEVELOPMENT_SCIENCE_V1', state }),
  })
}
