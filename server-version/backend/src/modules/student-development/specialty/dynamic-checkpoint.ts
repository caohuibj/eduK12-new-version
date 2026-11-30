import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { advanceDynamicSteps, type DynamicState } from './dynamic-steps'
import type { DynamicConfig } from './identity'
import type { SpecialtyBank } from './materials'
import { freezeDynamicPlan, type InitialVisitEvidence } from './objective-plans'
import { dynamicTranscript } from './transcripts'

const mismatch = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

export function advanceDynamicCheckpoint(db: CompositeCheckpointDb, input: {
  binding: ControlledSlotBinding
  config: DynamicConfig
  seed: string
  caseBinding: string
  prior?: InitialVisitEvidence
  bank: SpecialtyBank
  action: ControlledStepCommand
  expectedRevision: number
  now: Date
}) {
  return advanceControlledCheckpoint<DynamicState, ReturnType<typeof advanceDynamicSteps>['view']>(db, {
    ...input,
    advance(stored, now) {
      const parsed = stored ? dynamicTranscript.safeParse(stored) : undefined
      if (parsed && (!parsed.success || parsed.data.caseBinding !== input.caseBinding
        || parsed.data.prior?.initialFinalHash !== input.prior?.initialFinalHash)) return mismatch()
      const state = parsed?.data.state
      const plan = freezeDynamicPlan(input.bank, input.config, { seed: input.seed,
        caseBinding: input.caseBinding, admissionMs: state?.startsAt ?? now }, input.prior)
      return advanceDynamicSteps(input.bank, plan, state, input.action, now)
    },
    serialize: state => ({ kind: 'STUDENT_DEVELOPMENT_DYNAMIC_V1', caseBinding: input.caseBinding, prior: input.prior ?? null, state }),
  })
}
