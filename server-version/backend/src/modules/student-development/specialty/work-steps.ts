import { z } from 'zod'
import type { ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { projectWorkItem, type SpecialtyBank } from './materials'
import { validateWorkResponse, workResponse, type freezeWorkPlan, type WorkResponse } from './work-plans'

type WorkPlan = ReturnType<typeof freezeWorkPlan>
const clock = z.number().int().nonnegative()
const omissionReason = z.enum(['SKIPPED', 'TIMEOUT', 'INTERRUPTED'])
const workRecord = z.object({
  itemId: z.string().min(1).max(80), response: workResponse.nullable(), elapsedMs: clock, missing: omissionReason.optional(),
}).strict()
export const workState = z.object({
  phase: z.enum(['guide', 'item', 'between', 'paused', 'finished']),
  startsAt: clock, lastAt: clock, formalAt: clock.nullable(), pausedAt: clock.nullable(), pausedMs: clock, visibleAt: clock.nullable(), planHash: z.string().length(64),
  endReason: z.enum(['COMPLETED', 'TASK_TIME_LIMIT', 'STOPPED', 'INTERRUPTED', 'RESTART_REQUIRED']).nullable(),
  records: z.array(workRecord).max(9),
}).strict()
export type WorkState = z.infer<typeof workState>

const command = z.union([
  z.object({ kind: z.literal('submitWork'), itemId: z.string().max(80), response: workResponse }).strict(),
  z.object({ kind: z.enum(['confirmUnderstanding', 'next', 'skip', 'timeout', 'stop', 'focusLoss', 'pause']) }).strict(),
])
const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }
const remaining = (plan: WorkPlan, state: WorkState, now: number) => state.formalAt === null
  ? plan.maxMs : Math.max(0, plan.maxMs - (now - state.formalAt - state.pausedMs))
const done = (state: WorkState, endReason: NonNullable<WorkState['endReason']>): WorkState =>
  ({ ...state, phase: 'finished', visibleAt: null, endReason })

function currentItem(bank: SpecialtyBank, plan: WorkPlan, state: WorkState) {
  const expected = plan.items[state.records.length]
  const source = bank[plan.task].find(row => row.id === expected?.itemId)
  return source ? { source, expected } : fail()
}
function show(bank: SpecialtyBank, plan: WorkPlan, state: WorkState, now: number) {
  if (state.phase === 'finished') return { state, view: null }
  if (state.phase !== 'item') return { state, view: { kind: 'workControl' as const, phase: state.phase,
    task: plan.task, recorded: state.records.length, total: plan.items.length } }
  const { source, expected } = currentItem(bank, plan, state)
  const visibleAt = state.visibleAt ?? now
  return { state: { ...state, visibleAt }, view: { kind: 'workItem' as const, item: projectWorkItem(source),
    index: state.records.length + 1, total: plan.items.length,
    timeLeftMs: Math.min(expected.timeMs - (now - visibleAt), remaining(plan, state, now)) } }
}
function record(bank: SpecialtyBank, plan: WorkPlan, state: WorkState, now: number, response: WorkResponse | null,
  missing?: z.infer<typeof omissionReason>,
) {
  if (state.visibleAt === null) return fail()
  const { source } = currentItem(bank, plan, state)
  const elapsedMs = now - state.visibleAt
  const capture = { itemId: source.id, response: response ? validateWorkResponse(source, response) : null, elapsedMs, ...(missing ? { missing } : {}) }
  const updated: WorkState = { ...state, visibleAt: null, phase: 'between', records: [...state.records, capture] }
  return updated.records.length === plan.items.length ? done(updated, 'COMPLETED') : updated
}

export function advanceWorkSteps(bank: SpecialtyBank, plan: WorkPlan, stored: WorkState | undefined,
  action: ControlledStepCommand, nowMs: number, confirmedSchoolProctor: boolean,
) {
  if (stored && stored.planHash !== plan.planHash) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  if (!stored && action.type !== 'start') return fail()
  const now = Math.max(stored?.lastAt ?? nowMs, nowMs)
  let state: WorkState = stored ? { ...stored, lastAt: now } : {
    phase: 'guide', startsAt: now, lastAt: now, formalAt: null, pausedAt: null, pausedMs: 0, visibleAt: null, planHash: plan.planHash, endReason: null, records: [],
  }
  const cmd = action.type === 'commit' ? command.parse(action.command) : null
  const restarting = stored && stored.phase !== 'paused' && (action.type === 'start' || action.type === 'refresh')
  const overdue = state.phase !== 'paused' && remaining(plan, state, now) === 0
  const active = state.phase === 'item' && state.visibleAt !== null
  const timedOut = active && state.visibleAt !== null
    && now - state.visibleAt >= currentItem(bank, plan, state).expected.timeMs
  if (restarting || overdue || cmd?.kind === 'stop' || cmd?.kind === 'focusLoss') {
    if (active) state = record(bank, plan, state, now, null, timedOut || overdue ? 'TIMEOUT' : 'INTERRUPTED')
    return show(bank, plan, done(state, restarting ? 'RESTART_REQUIRED' : overdue ? 'TASK_TIME_LIMIT'
      : cmd?.kind === 'focusLoss' ? 'INTERRUPTED' : 'STOPPED'), now)
  }
  if (timedOut) return show(bank, plan, record(bank, plan, state, now, null, 'TIMEOUT'), now)
  if (!cmd) return show(bank, plan, state, now)
  if (state.phase === 'guide' && cmd.kind === 'confirmUnderstanding' && confirmedSchoolProctor) {
    state = { ...state, phase: 'item', formalAt: now }
  } else if (state.phase === 'between' && cmd.kind === 'pause') {
    state = { ...state, phase: 'paused', pausedAt: now }
  } else if (state.phase === 'paused' && cmd.kind === 'next' && state.pausedAt !== null) {
    state = { ...state, phase: 'item', pausedMs: state.pausedMs + now - state.pausedAt, pausedAt: null }
  } else if (state.phase === 'between' && cmd.kind === 'next') {
    state = { ...state, phase: 'item' }
  } else if (active && cmd.kind === 'submitWork' && cmd.itemId === currentItem(bank, plan, state).source.id) {
    state = record(bank, plan, state, now, cmd.response)
  } else if (active && cmd.kind === 'skip') {
    state = record(bank, plan, state, now, null, 'SKIPPED')
  } else if (!(active && cmd.kind === 'timeout')) return fail()
  return show(bank, plan, state, now)
}
