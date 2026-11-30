import { z } from 'zod'
import type { ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { projectScienceItem, specialtyChoice, type SpecialtyBank } from './materials'
import type { SciencePlan } from './objective-plans'
import { objectiveObservation, type ObjectiveObservation } from './objective-scoring'

const ms = z.number().int().nonnegative()
export const scienceState = z.object({
  planHash: z.string().length(64), startsAt: ms, lastAt: ms, formalAt: ms.nullable(),
  presentedAt: ms.nullable(), pausedAt: ms.nullable(), pausedMs: ms,
  phase: z.enum(['practice', 'practiceReview', 'ready', 'formal', 'between', 'paused', 'finished']),
  practiceIndex: z.union([z.literal(0), z.literal(1)]), retry: z.boolean(), practicedCorrect: z.boolean().nullable(),
  records: z.array(objectiveObservation).max(36),
  endReason: z.enum(['COMPLETED', 'PRACTICE_NOT_UNDERSTOOD', 'TASK_TIME_LIMIT', 'STOPPED', 'RESTART_REQUIRED']).nullable(),
}).strict()
export type ScienceState = z.infer<typeof scienceState>

const command = z.union([
  z.object({ kind: z.literal('practice'), option: z.enum(['A', 'B', 'C']) }).strict(),
  z.object({ kind: z.literal('answer'), itemId: z.string().max(80), choice: specialtyChoice }).strict(),
  z.object({ kind: z.enum(['next', 'skip', 'stop', 'timeout', 'focusLoss', 'pause']) }).strict(),
])
const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }
const end = (state: ScienceState, endReason: NonNullable<ScienceState['endReason']>): ScienceState =>
  ({ ...state, phase: 'finished', endReason, presentedAt: null, pausedAt: null })

const remaining = (plan: SciencePlan, state: ScienceState, now: number) =>
  state.formalAt === null ? plan.maxMs : Math.max(0, plan.maxMs - (now - state.formalAt - state.pausedMs))

function currentItem(bank: SpecialtyBank, plan: SciencePlan, state: ScienceState) {
  const expected = plan.items[state.records.length]
  const item = bank.G06.find(row => row.id === expected?.itemId)
  return item ?? fail()
}

function draw(bank: SpecialtyBank, plan: SciencePlan, state: ScienceState, now: number) {
  if (state.phase === 'finished') return { state, view: null }
  if (state.phase === 'formal') {
    const presentedAt = state.presentedAt ?? now
    return { state: { ...state, presentedAt }, view: { kind: 'scienceItem' as const, item: projectScienceItem(currentItem(bank, plan, state)),
      index: state.records.length + 1, total: plan.items.length, timeLeftMs: Math.min(plan.itemMs - (now - presentedAt), remaining(plan, state, now)) } }
  }
  return { state, view: { kind: 'scienceControl' as const, phase: state.phase, practiceIndex: state.practiceIndex,
    practicedCorrect: state.practicedCorrect, retry: state.retry, recorded: state.records.length, total: plan.items.length } }
}

function record(bank: SpecialtyBank, plan: SciencePlan, state: ScienceState, now: number,
  choice: ObjectiveObservation['choice'], omission?: ObjectiveObservation['omission'],
): ScienceState {
  if (state.presentedAt === null) return fail()
  const item = currentItem(bank, plan, state)
  if (choice && !item.options.some(option => option.id === choice)) return fail()
  const row: ObjectiveObservation = { itemId: item.id, choice, elapsedMs: now - state.presentedAt, ...(omission ? { omission } : {}) }
  const recorded: ScienceState = { ...state, phase: 'between', presentedAt: null, records: [...state.records, row] }
  if (remaining(plan, state, now) === 0) return end(recorded, 'TASK_TIME_LIMIT')
  return recorded.records.length === plan.items.length ? end(recorded, 'COMPLETED') : recorded
}

export function advanceScienceSteps(bank: SpecialtyBank, plan: SciencePlan, stored: ScienceState | undefined,
  action: ControlledStepCommand, nowMs: number,
) {
  if (stored && stored.planHash !== plan.planHash) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  if (!stored && action.type !== 'start') return fail()
  const now = Math.max(stored?.lastAt ?? nowMs, nowMs)
  let state: ScienceState = stored ? { ...stored, lastAt: now } : {
    phase: 'practice', planHash: plan.planHash, startsAt: now, lastAt: now, practiceIndex: 0, retry: false, practicedCorrect: null,
    records: [], endReason: null, formalAt: null, presentedAt: null, pausedAt: null, pausedMs: 0,
  }
  const cmd = action.type === 'commit' ? command.parse(action.command) : null
  const running = state.phase === 'formal' && state.presentedAt !== null
  const restarted = stored && (action.type === 'start' || action.type === 'refresh')
  const overdue = state.phase !== 'paused' && remaining(plan, state, now) === 0
  const timedOut = state.presentedAt !== null && now - state.presentedAt >= plan.itemMs
  if (restarted || overdue || cmd?.kind === 'stop') {
    if (running) state = record(bank, plan, state, now, null, timedOut || overdue ? 'TIMEOUT' : 'INTERRUPTED')
    return draw(bank, plan, end(state, restarted ? 'RESTART_REQUIRED' : overdue ? 'TASK_TIME_LIMIT' : 'STOPPED'), now)
  }
  if (running && timedOut) return draw(bank, plan, record(bank, plan, state, now, null, 'TIMEOUT'), now)
  if (!cmd) return draw(bank, plan, state, now)

  if (state.phase === 'practice' && cmd.kind === 'practice') {
    // Both independent demonstrations have a single sanctioned claim.
    state = { ...state, phase: 'practiceReview', practicedCorrect: cmd.option === (state.practiceIndex === 0 ? 'A' : 'B') }
  } else if (state.phase === 'practiceReview' && cmd.kind === 'next') {
    if (!state.practicedCorrect) {
      state = state.retry ? end(state, 'PRACTICE_NOT_UNDERSTOOD')
        : { ...state, phase: 'practice', retry: true, practicedCorrect: null }
    } else {
      state = { ...state, phase: state.practiceIndex === 0 ? 'practice' : 'ready',
        practiceIndex: 1, retry: false, practicedCorrect: null }
    }
  } else if (state.phase === 'ready' && cmd.kind === 'next') {
    state = { ...state, phase: 'formal', formalAt: now }
  } else if (running) {
    if (cmd.kind === 'answer' && cmd.itemId === currentItem(bank, plan, state).id) {
      state = record(bank, plan, state, now, cmd.choice)
    } else if (cmd.kind === 'skip' || cmd.kind === 'focusLoss') {
      state = record(bank, plan, state, now, null, cmd.kind === 'skip' ? 'SKIPPED' : 'FOCUS_LOSS')
      if (cmd.kind === 'focusLoss' && state.phase !== 'finished') state = { ...state, phase: 'paused', pausedAt: now }
    } else if (cmd.kind !== 'timeout') return fail()
  } else if (state.phase === 'between' && cmd.kind === 'next') {
    state = { ...state, phase: 'formal' }
  } else if (state.phase === 'between' && cmd.kind === 'pause') {
    state = { ...state, phase: 'paused', pausedAt: now }
  } else if (state.phase === 'paused' && cmd.kind === 'next' && state.pausedAt !== null) {
    state = { ...state, phase: 'formal', pausedMs: state.pausedMs + now - state.pausedAt, pausedAt: null }
  } else return fail()
  return draw(bank, plan, state, now)
}
