import {
  type CompositeCheckpointDb, CompositeCheckpointError, readCompositeCheckpoint, saveCompositeCheckpoint,
} from '../assessment-runtime/composite-checkpoint.service'
import { createTrialEnvelope } from '../cognitive/v2/trial-envelope'
import { StudentDevelopmentProtocolError } from './private-bank'

export type ControlledSlotBinding = {
  attemptId: string
  attemptEpoch: number
  publicationHash: string
  allowedSlotKeys: ReadonlySet<string>
  slotKey: string
  itemId: string
  expiresAt: Date
}
export type ControlledStepCommand = { type: 'start' | 'present' | 'refresh' } | { type: 'commit'; command: unknown }
type ControlledState = { phase: string; startsAt: number; lastAt: number; endReason?: string | null }

export async function advanceControlledCheckpoint<State extends ControlledState, View>(
  db: CompositeCheckpointDb, input: {
    binding: ControlledSlotBinding
    seed: string
    action: ControlledStepCommand
    expectedRevision: number
    now: Date
    advance: (stored: Record<string, unknown> | undefined, nowMs: number) => { state: State; view: View }
    serialize: (state: State) => Record<string, unknown>
  },
) {
  const { binding, seed, action, expectedRevision, now } = input
  const { slotKey, itemId, expiresAt, allowedSlotKeys, ...identity } = binding
  const nowMs = now.getTime()
  if (!allowedSlotKeys.has(slotKey) || !Number.isFinite(nowMs) || !Number.isFinite(expiresAt.getTime()) || nowMs >= expiresAt.getTime()) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')

  const snapshot = await readCompositeCheckpoint(db, { ...identity, now })
  if (snapshot.envelope?.lockedUnits[slotKey]) {
    if (action.type === 'refresh' || action.type === 'start') return { revision: snapshot.revision, status: 'LOCKED' as const, view: null }
    throw new CompositeCheckpointError(409, 'CHECKPOINT_LOCKED_UNIT_IMMUTABLE', '单元已完成并锁定')
  }
  if (snapshot.revision !== expectedRevision) {
    throw new CompositeCheckpointError(409, 'CHECKPOINT_CONFLICT', '作答进度已变化，请重新读取进度')
  }
  const { state, view } = input.advance(snapshot.envelope?.drafts[slotKey], nowMs)
  const payload = input.serialize(state)
  const drafts = { ...snapshot.envelope?.drafts, [slotKey]: payload }
  const finished = state.phase === 'finished'
  const lockUnit = finished ? {
    slotKey,
    unit: {
      unitType: 'COGNITIVE' as const,
      itemId,
      randomSeed: seed,
      trials: [createTrialEnvelope({
        trialIndex: 0, phase: 'test', startedAtPerfMs: 0, endedAtPerfMs: state.lastAt - state.startsAt,
        qualityEvents: state.endReason === 'RESTART_REQUIRED' ? ['runner_restart'] : [],
        payload,
      })],
    },
  } : undefined
  const next = await saveCompositeCheckpoint(db, {
    ...identity, expectedRevision, allowedSlotKeys, verifyAttemptActive: true, now, expiresAt, drafts,
    itemTimings: snapshot.envelope?.itemTimings, lockUnit,
  })
  return { revision: next.revision, status: finished ? 'LOCKED' as const : 'ACTIVE' as const, view }
}
