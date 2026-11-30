import type { CompositeCheckpointDb } from '../../assessment-runtime/composite-checkpoint.service'
import { advanceControlledCheckpoint, type ControlledSlotBinding, type ControlledStepCommand } from '../controlled-checkpoint'
import {
  commitArithmeticStep, initializeArithmeticSteps, presentArithmeticStep, type ArithmeticStepState,
} from './arithmetic-steps'
import {
  commitJudgmentStep, initializeJudgmentSteps, presentJudgmentStep, type JudgmentStepState,
} from './judgment-steps'
import { commitRestudyStep, initializeRestudySteps, presentRestudyStep, type RestudyStepState } from './restudy-steps'
import { LearningProtocolError, type PrivateLearningMaterials } from './materials'
import type { ArithmeticPlan, JudgmentPlan, RestudyPlan } from './protocol'

type State = ArithmeticStepState | JudgmentStepState | RestudyStepState
export type LearningPlan = ArithmeticPlan | JudgmentPlan | RestudyPlan

function step(
  materials: PrivateLearningMaterials, plan: LearningPlan, stored: Record<string, unknown> | undefined,
  action: ControlledStepCommand, now: number, facilitatorConfirmedProbability: boolean,
) {
  const initial = plan.task === 'M03' ? initializeJudgmentSteps(plan, now)
    : plan.task === 'M04' ? initializeRestudySteps(plan, now) : initializeArithmeticSteps(plan, now)
  const presenting = action.type === 'present' || (action.type === 'start' && !stored)
  if (!stored && !presenting) throw new LearningProtocolError('PROTOCOL_DEVIATION')
  if (stored && (stored.kind !== 'STUDENT_DEVELOPMENT_LEARNING_V1' || stored.task !== plan.task
    || !stored.state || typeof stored.state !== 'object' || (stored.state as State).planHash !== plan.planHash)) {
    throw new LearningProtocolError('REFERENCE_MISMATCH')
  }
  const prior = stored ? stored.state as State : initial
  const command = action.type === 'commit' ? action.command : { kind: 'restartRequired' }
  if (plan.task === 'M03') {
    const cursor = prior as JudgmentStepState
    return presenting
      ? presentJudgmentStep(materials, plan, cursor, cursor.revision, now)
      : { state: commitJudgmentStep(materials, plan, cursor, cursor.revision, command, now, facilitatorConfirmedProbability), view: null }
  }
  if (plan.task === 'M04') {
    const cursor = prior as RestudyStepState
    return presenting
      ? presentRestudyStep(materials, plan, cursor, cursor.revision, now)
      : commitRestudyStep(materials, plan, cursor, cursor.revision, command, now)
  }
  const cursor = prior as ArithmeticStepState
  return presenting
    ? presentArithmeticStep(materials, plan, cursor, cursor.revision, now)
    : { state: commitArithmeticStep(materials, plan, cursor, cursor.revision, command, now), view: null }
}

/**
 * Internal adapter for an already authorized School whole attempt and its
 * frozen server-issued slot. The caller must retain the existing transaction,
 * live consent and scope checks. Generic client-draft writes must not handle
 * these slots. They contain server-controlled states and locked transcripts.
 */
export async function advanceLearningCheckpoint(
  db: CompositeCheckpointDb, input: {
    binding: ControlledSlotBinding
    plan: LearningPlan
    materials: PrivateLearningMaterials
    action: ControlledStepCommand
    expectedRevision: number
    now: Date
    facilitatorConfirmedProbability?: boolean
  },
) {
  const { plan, materials, action } = input
  return advanceControlledCheckpoint<State, ReturnType<typeof step>['view']>(db, {
    ...input, seed: plan.seed,
    advance: (stored, now) => step(materials, plan, stored, action, now,
      input.facilitatorConfirmedProbability === true),
    serialize: state => ({ kind: 'STUDENT_DEVELOPMENT_LEARNING_V1', task: plan.task, state }),
  })
}
