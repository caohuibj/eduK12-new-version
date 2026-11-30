import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import type { ReasoningBank } from './materials'
import type { ReasoningPlan } from './protocol'
import { advanceReasoningSteps, reasoningStepState, type ReasoningStepState } from './steps'

export const reasoningTranscriptKind = 'STUDENT_DEVELOPMENT_REASONING_V1'

export function advanceReasoningCheckpoint(db: CompositeCheckpointDb, input: {
  binding: ControlledSlotBinding
  plan: ReasoningPlan
  prior?: ReasoningPlan
  materials: ReasoningBank
  action: ControlledStepCommand
  expectedRevision: number
  now: Date
}) {
  const { plan, prior, materials, action } = input
  return advanceControlledCheckpoint<ReasoningStepState, ReturnType<typeof advanceReasoningSteps>['view']>(db, {
    ...input, seed: plan.seed,
    advance(stored, now) {
      if (stored && (stored.kind !== reasoningTranscriptKind || stored.task !== plan.task
        || stored.caseBinding !== plan.caseBinding)) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      const state = stored ? reasoningStepState.parse(stored.state) : undefined
      return advanceReasoningSteps(materials, plan, state, action, now)
    },
    serialize: state => ({ kind: reasoningTranscriptKind, task: plan.task, caseBinding: plan.caseBinding,
      prior: prior ? { seed: prior.seed, hash: prior.planHash } : null, state }),
  })
}
