import { z } from 'zod'
import type { ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { projectReasoningItem, type ReasoningBank, type ReasoningOptionId } from './materials'
import type { ReasoningPlan } from './protocol'

const choice = z.enum(['A', 'B', 'C', 'D'])
const omission = z.enum(['SKIPPED', 'TIMEOUT', 'FOCUS_LOSS', 'INTERRUPTED'])
const ms = z.number().int().nonnegative()
const observation = z.object({
  itemId: z.string().min(1).max(80),
  choice: choice.nullable(),
  omission: omission.optional(),
  elapsedMs: ms,
}).strict()
const endReason = z.enum(['COMPLETED', 'TASK_TIME_LIMIT', 'STOPPED', 'RESTART_REQUIRED', 'PRACTICE_NOT_UNDERSTOOD'])
export const reasoningStepState = z.object({
  phase: z.enum(['practice', 'practiceFeedback', 'retryPractice', 'ready', 'formal', 'between', 'paused', 'finished']),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  startsAt: ms,
  lastAt: ms,
  formalStartedAt: ms.nullable(),
  pausedAt: ms.nullable(),
  pausedMs: ms,
  visibleAt: ms.nullable(),
  endReason: endReason.nullable(),
  practiceRound: z.union([z.literal(1), z.literal(2)]),
  practiceCount: z.number().int().min(0).max(4),
  practiceCorrect: z.number().int().min(0).max(4),
  practiceFeedback: z.enum(['correct', 'incorrect', 'skipped', 'timed']).nullable(),
  observations: z.array(observation).max(24),
}).strict()
export type ReasoningStepState = z.infer<typeof reasoningStepState>

const control = z.object({
  kind: z.enum(['continue', 'beginFormal', 'pause', 'focusLoss', 'stop', 'timeout', 'skip']),
}).strict()
const confirm = z.object({ kind: z.literal('answer'), itemId: z.string().max(80), choice }).strict()

const fail = (code: 'PROTOCOL_DEVIATION' | 'REFERENCE_MISMATCH' = 'PROTOCOL_DEVIATION'): never => {
  throw new StudentDevelopmentProtocolError(code)
}

const finish = (state: ReasoningStepState, reason: z.infer<typeof endReason>): ReasoningStepState => ({
  ...state, phase: 'finished', endReason: reason, visibleAt: null, pausedAt: null, practiceFeedback: null,
})

function taskRemaining(plan: ReasoningPlan, state: ReasoningStepState, now: number): number {
  return state.formalStartedAt === null
    ? plan.maxTaskMs : Math.max(0, plan.maxTaskMs - (now - state.formalStartedAt - state.pausedMs))
}

function present(bank: ReasoningBank, plan: ReasoningPlan, state: ReasoningStepState, now: number) {
  if (state.phase === 'finished') return { state, view: null }
  if (state.phase === 'practice' || state.phase === 'formal') {
    const practice = state.phase === 'practice'
    const index = practice ? state.practiceCount : state.observations.length
    const total = practice ? plan.practice.length : plan.formal.length
    const id = practice ? plan.practice[index] : plan.formal[index]?.id
    const row = bank[plan.task].find(item => item.id === id)
    if (!row) return fail('REFERENCE_MISMATCH')
    const visibleAt = state.visibleAt ?? now
    const timeLeftMs = Math.min(plan.perItemMs - (now - visibleAt), practice ? Infinity : taskRemaining(plan, state, now))
    return { state: { ...state, visibleAt },
      view: { phase: 'reasoningItem' as const, item: projectReasoningItem(row), timeLeftMs,
        index: index + 1, total, practice } }
  }
  return { state, view: { phase: 'reasoningControl' as const, step: state.phase,
    practiceCount: state.practiceCount, practiceFeedback: state.practiceFeedback,
    answered: state.observations.length, total: plan.formal.length } }
}

function record(
  bank: ReasoningBank, plan: ReasoningPlan, state: ReasoningStepState, now: number,
  answer: ReasoningOptionId | null, reason?: z.infer<typeof omission>,
): ReasoningStepState {
  if (state.visibleAt === null) return fail()
  const practice = state.phase === 'practice'
  const id = practice ? plan.practice[state.practiceCount] : plan.formal[state.observations.length]?.id
  const row = bank[plan.task].find(item => item.id === id)
  if (!row || (answer !== null && !row.options.some(option => option.id === answer))) return fail()
  if (practice) {
    const correct = answer !== null && !reason && answer === row.key
    if (reason === 'FOCUS_LOSS') return { ...state, visibleAt: null }
    return { ...state, phase: 'practiceFeedback', visibleAt: null,
      practiceCount: state.practiceCount + 1, practiceCorrect: state.practiceCorrect + Number(correct),
      practiceFeedback: correct ? 'correct' : reason === 'TIMEOUT' ? 'timed' : reason ? 'skipped' : 'incorrect' }
  }
  const observations = [...state.observations, { itemId: row.id, choice: answer, elapsedMs: now - state.visibleAt,
    ...(reason ? { omission: reason } : {}) }]
  const next: ReasoningStepState = { ...state, observations, visibleAt: null, phase: 'between' }
  if (taskRemaining(plan, state, now) === 0) return finish(next, 'TASK_TIME_LIMIT')
  return observations.length === plan.formal.length ? finish(next, 'COMPLETED') : next
}

function initial(plan: ReasoningPlan, now: number): ReasoningStepState {
  return { phase: 'practice', planHash: plan.planHash, startsAt: now, lastAt: now, formalStartedAt: null,
    visibleAt: null, pausedAt: null, pausedMs: 0, endReason: null, practiceRound: 1, practiceCount: 0,
    practiceCorrect: 0, practiceFeedback: null, observations: [] }
}

export function advanceReasoningSteps(
  bank: ReasoningBank, plan: ReasoningPlan, stored: ReasoningStepState | undefined, action: ControlledStepCommand, nowMs: number,
) {
  if (stored?.planHash !== undefined && stored.planHash !== plan.planHash) return fail('REFERENCE_MISMATCH')
  if (!stored && action.type !== 'start') return fail()
  const now = Math.max(stored?.lastAt ?? nowMs, nowMs)
  let state = stored ? { ...stored, lastAt: now } : initial(plan, now)
  const active = state.phase === 'practice' || state.phase === 'formal'
  if (stored && (action.type === 'start' || action.type === 'refresh')) {
    if (state.phase === 'formal' && state.visibleAt !== null) state = record(bank, plan, state, now, null, 'INTERRUPTED')
    return present(bank, plan, finish(state, 'RESTART_REQUIRED'), now)
  }
  const expired = active && state.visibleAt !== null
    && (now - state.visibleAt >= plan.perItemMs || (state.phase === 'formal' && taskRemaining(plan, state, now) === 0))
  if (expired) {
    return present(bank, plan, record(bank, plan, state, now, null, 'TIMEOUT'), now)
  }
  if (action.type !== 'commit') return present(bank, plan, state, now)
  const command = z.union([control, confirm]).safeParse(action.command)
  if (!command.success) return fail()
  const cmd = command.data
  if (cmd.kind === 'stop') {
    if (state.phase === 'formal' && state.visibleAt !== null) state = record(bank, plan, state, now, null, 'INTERRUPTED')
    return present(bank, plan, finish(state, 'STOPPED'), now)
  }
  if (cmd.kind === 'answer' || cmd.kind === 'skip' || cmd.kind === 'focusLoss') {
    if (!active || state.visibleAt === null) return fail()
    const activeId = state.phase === 'practice' ? plan.practice[state.practiceCount] : plan.formal[state.observations.length]?.id
    if (cmd.kind === 'answer' && cmd.itemId !== activeId) return fail()
    const wasPractice = state.phase === 'practice'
    state = record(bank, plan, state, now, cmd.kind === 'answer' ? cmd.choice : null,
      cmd.kind === 'skip' ? 'SKIPPED' : cmd.kind === 'focusLoss' ? 'FOCUS_LOSS' : undefined)
    if (cmd.kind === 'focusLoss') return wasPractice
      ? { state, view: { phase: 'reasoningControl' as const, step: 'practiceInterruption' as const, practiceCount: state.practiceCount,
        practiceFeedback: null, answered: 0, total: plan.formal.length } }
      : present(bank, plan, state.phase === 'finished' ? state : { ...state, phase: 'paused', pausedAt: now }, now)
    return present(bank, plan, state, now)
  }
  if (state.phase === 'between' && taskRemaining(plan, state, now) === 0)
    return present(bank, plan, finish(state, 'TASK_TIME_LIMIT'), now)
  if (cmd.kind === 'beginFormal' && state.phase === 'ready') {
    state = { ...state, phase: 'formal', formalStartedAt: now }
  } else if (cmd.kind === 'pause' && state.phase === 'between') {
    state = { ...state, phase: 'paused', pausedAt: now }
  } else if (cmd.kind === 'continue' && state.phase === 'practice' && state.visibleAt === null) {
    return present(bank, plan, state, now)
  } else if (cmd.kind === 'continue' && state.phase === 'practiceFeedback') {
    const phase = state.practiceCount < plan.practice.length ? 'practice' : state.practiceCorrect >= 3 ? 'ready' : 'retryPractice'
    state = { ...state, phase, practiceFeedback: null }
    if (phase === 'retryPractice' && state.practiceRound === 2) state = finish(state, 'PRACTICE_NOT_UNDERSTOOD')
  } else if (cmd.kind === 'continue' && state.phase === 'retryPractice') {
    state = { ...state, phase: 'practice', practiceCount: 0, practiceCorrect: 0, practiceRound: 2 }
  } else if (cmd.kind === 'continue' && state.phase === 'paused' && state.pausedAt !== null) {
    state = { ...state, phase: 'formal', pausedMs: state.pausedMs + now - state.pausedAt, pausedAt: null }
  } else if (cmd.kind === 'continue' && state.phase === 'between') {
    state = { ...state, phase: 'formal' }
  } else if (cmd.kind !== 'timeout' || !active) {
    return fail()
  }
  return present(bank, plan, state, now)
}
