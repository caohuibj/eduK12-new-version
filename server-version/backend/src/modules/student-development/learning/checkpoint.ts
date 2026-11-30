import {
  type CompositeCheckpointDb, CompositeCheckpointError, readCompositeCheckpoint, saveCompositeCheckpoint,
} from '../../assessment-runtime/composite-checkpoint.service'
import { createTrialEnvelope } from '../../cognitive/v2/trial-envelope'
import {
  commitArithmeticStep, initializeArithmeticSteps, presentArithmeticStep, type ArithmeticStepState,
} from './arithmetic-steps'
import {
  commitJudgmentStep, initializeJudgmentSteps, presentJudgmentStep, type JudgmentStepState,
} from './judgment-steps'
import { commitRestudyStep, initializeRestudySteps, presentRestudyStep, type RestudyStepState } from './restudy-steps'
import { LearningProtocolError, type PrivateLearningMaterials } from './materials'
import type { ArithmeticPlan, JudgmentPlan, RestudyPlan } from './protocol'

type SlotBinding = {
  attemptId: string
  attemptEpoch: number
  publicationHash: string
  allowedSlotKeys: ReadonlySet<string>
  slotKey: string
  itemId: string
  expiresAt: Date
}

type Command = { type: 'start' | 'present' } | { type: 'commit'; command: unknown } | { type: 'refresh' }
type State = ArithmeticStepState | JudgmentStepState | RestudyStepState
export type LearningPlan = ArithmeticPlan | JudgmentPlan | RestudyPlan

function step(
  materials: PrivateLearningMaterials, plan: LearningPlan, stored: Record<string, unknown> | undefined,
  action: Command, now: number, facilitatorConfirmedProbability: boolean,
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
    binding: SlotBinding
    plan: LearningPlan
    materials: PrivateLearningMaterials
    action: Command
    expectedRevision: number
    now: Date
    facilitatorConfirmedProbability?: boolean
  },
) {
  const { binding, plan, materials, action, expectedRevision, now } = input
  const { slotKey, itemId, expiresAt, allowedSlotKeys, ...identity } = binding
  const nowMs = now.getTime()
  if (!allowedSlotKeys.has(slotKey) || !Number.isFinite(nowMs) || !Number.isFinite(expiresAt.getTime())
    || nowMs >= expiresAt.getTime()) throw new LearningProtocolError('REFERENCE_MISMATCH')

  const snapshot = await readCompositeCheckpoint(db, { ...identity, now })
  const locked = snapshot.envelope?.lockedUnits[slotKey]
  if (locked) {
    if (action.type === 'refresh' || action.type === 'start') return { revision: snapshot.revision, status: 'LOCKED' as const, view: null }
    throw new CompositeCheckpointError(409, 'CHECKPOINT_LOCKED_UNIT_IMMUTABLE', '单元已完成并锁定')
  }
  if (snapshot.revision !== expectedRevision) {
    throw new CompositeCheckpointError(409, 'CHECKPOINT_CONFLICT', '作答进度已变化，请重新读取进度')
  }

  const { state, view } = step(materials, plan, snapshot.envelope?.drafts[slotKey], action, nowMs,
    input.facilitatorConfirmedProbability === true)
  const drafts = { ...snapshot.envelope?.drafts }
  drafts[slotKey] = { kind: 'STUDENT_DEVELOPMENT_LEARNING_V1', task: plan.task, state }
  const finished = state.phase === 'finished'
  const lockUnit = finished ? {
    slotKey,
    unit: {
      unitType: 'COGNITIVE' as const,
      itemId,
      randomSeed: plan.seed,
      trials: [createTrialEnvelope({
        trialIndex: 0, phase: 'test', startedAtPerfMs: 0, endedAtPerfMs: state.lastAt - state.startsAt,
        qualityEvents: state.endReason === 'RESTART_REQUIRED' ? ['runner_restart'] : [],
        payload: { kind: 'STUDENT_DEVELOPMENT_LEARNING_V1', task: plan.task, state },
      })],
    },
  } : undefined
  const next = await saveCompositeCheckpoint(db, {
    ...identity, expectedRevision, allowedSlotKeys, verifyAttemptActive: true, now, expiresAt, drafts,
    itemTimings: snapshot.envelope?.itemTimings, lockUnit,
  })
  return { revision: next.revision, status: finished ? 'LOCKED' as const : 'ACTIVE' as const, view }
}
