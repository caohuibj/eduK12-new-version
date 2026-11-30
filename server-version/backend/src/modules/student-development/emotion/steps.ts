import { z } from 'zod'
import type { ControlledStepCommand } from '../controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { emotionChoice, projectEmotionItem, type EmotionBank, type EmotionPlan } from './materials'

const ms = z.number().int().nonnegative()
const removal = z.enum(['SKIPPED', 'AMBIGUITY_REVIEW', 'TIMEOUT', 'FOCUS_LOSS', 'INTERRUPTED'])
export const emotionRecord = z.object({
  id: z.string().max(80), choice: emotionChoice.nullable(), removal: removal.optional(), elapsedMs: ms,
}).strict()
export const emotionStateSchema = z.object({
  phase: z.enum(['practice', 'feedback', 'retry', 'ready', 'formal', 'paused', 'finished']),
  planHash: z.string().regex(/^[a-f0-9]{64}$/), startsAt: ms, lastAt: ms, visibleAt: ms.nullable(),
  formalAt: ms.nullable(), pausedAt: ms.nullable(), pausedMs: ms,
  practiceN: z.number().int().min(0).max(2), practiceCorrect: z.number().int().min(0).max(2),
  repeated: z.boolean(), feedback: z.boolean().nullable(), records: z.array(emotionRecord).max(12),
  endReason: z.enum(['COMPLETED', 'TIME_LIMIT', 'PRACTICE_NOT_UNDERSTOOD', 'STOPPED', 'RESTART_REQUIRED']).nullable(),
}).strict()
export type EmotionState = z.infer<typeof emotionStateSchema>
const command = z.union([
  z.object({ kind: z.literal('answer'), itemId: z.string().max(80), choice: emotionChoice }).strict(),
  z.object({ kind: z.enum(['next', 'skip', 'ambiguous', 'timeout', 'focusLoss', 'stop']) }).strict(),
])
const fail = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }
const end = (state: EmotionState, endReason: NonNullable<EmotionState['endReason']>): EmotionState =>
  ({ ...state, phase: 'finished', endReason, visibleAt: null, feedback: null })
const remaining = (plan: EmotionPlan, state: EmotionState, now: number) => state.formalAt === null
  ? plan.maxMs : Math.max(0, plan.maxMs - (now - state.formalAt - state.pausedMs))

function current(bank: EmotionBank, plan: EmotionPlan, state: EmotionState) {
  const id = state.phase === 'practice' ? plan.practice[state.practiceN] : plan.formal[state.records.length]?.id
  return bank.find(item => item.id === id) ?? fail()
}
function render(bank: EmotionBank, plan: EmotionPlan, state: EmotionState, now: number) {
  if (state.phase === 'finished') return { state, view: null }
  if (state.phase !== 'practice' && state.phase !== 'formal') return {
    state, view: { kind: 'emotionControl' as const, phase: state.phase, correct: state.feedback },
  }
  const visibleAt = state.visibleAt ?? now
  const practice = state.phase === 'practice'
  return { state: { ...state, visibleAt }, view: { kind: 'emotionItem' as const, practice,
    item: projectEmotionItem(current(bank, plan, state)), timeLeftMs: Math.min(remaining(plan, state, now), plan.itemMs - (now - visibleAt)),
    total: practice ? 2 : 12, index: (practice ? state.practiceN : state.records.length) + 1 } }
}
function record(bank: EmotionBank, plan: EmotionPlan, state: EmotionState, now: number,
  choice: z.infer<typeof emotionChoice> | null, reason?: z.infer<typeof removal>,
) {
  if (state.visibleAt === null) return fail()
  const item = current(bank, plan, state)
  if (choice && !item.options.some(option => option.id === choice)) return fail()
  if (state.phase === 'practice') {
    const correct = choice === item.key
    return { ...state, phase: 'feedback' as const, feedback: correct, visibleAt: null, practiceN: state.practiceN + 1,
      practiceCorrect: state.practiceCorrect + Number(correct) }
  }
  const updated = { ...state, visibleAt: null, records: [...state.records, { id: item.id, choice,
    elapsedMs: now - state.visibleAt, ...(reason ? { removal: reason } : {}) }] }
  return updated.records.length === 12 ? end(updated, 'COMPLETED') : updated
}

export function advanceEmotion(bank: EmotionBank, plan: EmotionPlan, prior: EmotionState | undefined,
  action: ControlledStepCommand, at: number,
) {
  if (prior && prior.planHash !== plan.planHash) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  if (!prior && action.type !== 'start') return fail()
  const now = Math.max(prior?.lastAt ?? at, at)
  let state: EmotionState = prior ? { ...prior, lastAt: now } : {
    phase: 'practice', planHash: plan.planHash, startsAt: now, lastAt: now, visibleAt: null, formalAt: null, pausedAt: null,
    pausedMs: 0, practiceN: 0, practiceCorrect: 0, repeated: false, feedback: null, records: [], endReason: null,
  }
  const cmd = action.type === 'commit' ? command.parse(action.command) : null
  const active = (state.phase === 'practice' || state.phase === 'formal') && state.visibleAt !== null
  const expiredTask = state.phase !== 'paused' && remaining(plan, state, now) === 0
  const expiredItem = active && state.visibleAt !== null && now - state.visibleAt >= plan.itemMs
  const restart = prior && (action.type === 'start' || action.type === 'refresh')
  if (restart || cmd?.kind === 'stop' || expiredTask) {
    if (state.phase === 'formal' && active) state = record(bank, plan, state, now, null, expiredTask ? 'TIMEOUT' : 'INTERRUPTED')
    return render(bank, plan, end(state, restart ? 'RESTART_REQUIRED' : expiredTask ? 'TIME_LIMIT' : 'STOPPED'), now)
  }
  if (expiredItem) return render(bank, plan, record(bank, plan, state, now, null, 'TIMEOUT'), now)
  if (!cmd) return render(bank, plan, state, now)
  if (active && cmd.kind === 'answer') {
    if (current(bank, plan, state).id !== cmd.itemId) return fail()
    state = record(bank, plan, state, now, cmd.choice)
  } else if (active && (cmd.kind === 'skip' || cmd.kind === 'ambiguous' || cmd.kind === 'focusLoss')) {
    const wasFormal = state.phase === 'formal'
    state = record(bank, plan, state, now, null, cmd.kind === 'ambiguous' ? 'AMBIGUITY_REVIEW'
      : cmd.kind === 'focusLoss' ? 'FOCUS_LOSS' : 'SKIPPED')
    if (wasFormal && cmd.kind === 'focusLoss' && state.phase !== 'finished') state = { ...state, phase: 'paused', pausedAt: now }
  } else if (state.phase === 'feedback' && cmd.kind === 'next') {
    if (state.practiceN < 2) state = { ...state, phase: 'practice', feedback: null }
    else if (state.practiceCorrect === 2) state = { ...state, phase: 'ready', feedback: null }
    else if (!state.repeated) state = { ...state, phase: 'retry', feedback: null }
    else state = end(state, 'PRACTICE_NOT_UNDERSTOOD')
  } else if (state.phase === 'retry' && cmd.kind === 'next') {
    state = { ...state, phase: 'practice', repeated: true, practiceN: 0, practiceCorrect: 0 }
  } else if (state.phase === 'ready' && cmd.kind === 'next') {
    state = { ...state, phase: 'formal', formalAt: now }
  } else if (state.phase === 'paused' && state.pausedAt !== null && cmd.kind === 'next') {
    state = { ...state, phase: 'formal', pausedMs: state.pausedMs + now - state.pausedAt, pausedAt: null }
  } else if (!(active && cmd.kind === 'timeout')) return fail()
  return render(bank, plan, state, now)
}
