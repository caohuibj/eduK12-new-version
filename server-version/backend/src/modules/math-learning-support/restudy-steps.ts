import { z } from 'zod'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { ControlledStepCommand } from '../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { mathSupportTimeZoneSchema } from './learning-identity'
import { projectMathLearningItem, type MathRestudyMaterial } from './learning-materials'
import { mathRestudyRoundSchema, type MathRestudyResponse, type MathRestudyRound } from './restudy-scoring'

const ms = z.number().int().nonnegative()
const id = z.string().min(1).max(100)
const option = z.enum(['A', 'B', 'C', 'D'])
const roundNumber = z.union([z.literal(1), z.literal(2)])
const phase = z.enum(['instructions', 'practice', 'practiceFeedback', 'round_ready', 'initial', 'pretest', 'feedback', 'restudy', 'posttest', 'round_break', 'finished'])
const endReason = z.enum(['COMPLETED', 'STOPPED', 'SEGMENT_TIME_LIMIT'])
export const mathRestudyStateSchema = z.object({
  version: z.literal(1), bindingHash: id, timeZone: mathSupportTimeZoneSchema,
  phase, endReason: endReason.nullable(), startsAt: ms, lastAt: ms, phaseStartedAt: ms,
  position: z.number().int().min(0).max(11), practiceCorrect: z.boolean(), rounds: z.array(mathRestudyRoundSchema).max(2),
}).strict()
type State = z.infer<typeof mathRestudyStateSchema>
type Phase = State['phase']
export const mathRestudyFeedbackOpenedSchema = z.object({
  phase: z.literal('mathRestudyFeedbackOpened'), round: roundNumber, itemId: id,
}).strict()
export type MathRestudyFeedbackOpened = z.infer<typeof mathRestudyFeedbackOpenedSchema>
const command = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['startPractice', 'nextPractice', 'beginRound', 'resumeRound', 'interrupt', 'stop']) }).strict(),
  z.object({ kind: z.literal('answer'), itemId: id, optionKey: option }).strict(),
  z.object({ kind: z.literal('skip'), itemId: id }).strict(),
  z.object({ kind: z.literal('completeCard'), cardToken: id, visibleMs: ms.max(6_000) }).strict(),
  z.object({ kind: z.literal('viewFeedback'), round: roundNumber, itemId: id }).strict(),
  z.object({ kind: z.literal('startRestudy'), round: roundNumber,
    indices: z.array(z.number().int().min(0).max(11)).length(4).optional() }).strict(),
])
type Command = z.infer<typeof command>

export class MathRestudyFeedbackError extends Error {
  readonly statusCode: number
  constructor(readonly code: 'PRETEST_NOT_COMPLETE' | 'FEEDBACK_CLOSED' | 'FEEDBACK_UNAVAILABLE') {
    super({ PRETEST_NOT_COMPLETE: '前测尚未完成。', FEEDBACK_CLOSED: '本轮已关闭查看答案。', FEEDBACK_UNAVAILABLE: '当前反馈不可用。' }[code])
    this.statusCode = code === 'FEEDBACK_UNAVAILABLE' ? 404 : 409
  }
}

const invalid = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }
const enter = (state: State, phase: Phase, now: number, position = 0) => {
  state.phase = phase
  state.phaseStartedAt = now
  state.position = position
}
const activeRound = (state: State) => state.rounds[state.rounds.length - 1]
const materialRound = (material: MathRestudyMaterial, state: State) => material.rounds[state.rounds.length - 1]
const cardToken = (state: State) => canonicalHash({
  bindingHash: state.bindingHash, phase: state.phase, startedAt: state.phaseStartedAt, round: state.rounds.length, index: state.position,
})
function startRound(state: State, round: 1 | 2, now: number) {
  state.rounds.push({ round, startedAt: now, endedAt: null, completed: false, learningExposureValid: true, restudyExposureValid: true,
    initial: [], restudy: [], pre: [], post: [], selected: [], feedbackViews: [] })
  enter(state, 'initial', now)
}
function finish(state: State, reason: z.infer<typeof endReason>, now: number) {
  state.endReason = reason
  enter(state, 'finished', now)
}
function selectedCard(state: State) {
  return state.phase === 'initial' ? state.position : activeRound(state).selected[state.position]
}

function closeEarly(material: MathRestudyMaterial, state: State, now: number, timedOut: boolean) {
  const record = activeRound(state)
  const round = materialRound(material, state)
  if (record && !record.completed) {
    const activeSet = state.phase === 'pretest' ? 'pre' : state.phase === 'posttest' ? 'post' : null
    if (state.phase === 'initial' || state.phase === 'restudy') {
      const isInitial = state.phase === 'initial'
      const exposures = isInitial ? record.initial : record.restudy
      exposures.push({ cardIndex: selectedCard(state), serverElapsedMs: now - state.phaseStartedAt,
        clientVisibleMs: 0, foreground: false, interrupted: true })
      if (isInitial) record.learningExposureValid = false
      else record.restudyExposureValid = false
    }
    for (const [rows, items, active] of [[record.pre, round.pretest, activeSet === 'pre'],
      [record.post, round.posttest, activeSet === 'post']] as const) {
      if (active) rows.push({ itemId: items[rows.length].item_id, optionKey: null,
        status: timedOut ? 'SEGMENT_TIME_LIMIT' : 'INTERRUPTED', elapsedMs: Math.min(material.maximum_item_ms, now - state.phaseStartedAt) })
      for (const item of items.slice(rows.length)) rows.push({ itemId: item.item_id, optionKey: null, status: 'NOT_REACHED', elapsedMs: 0 })
    }
    record.endedAt = now
  }
  finish(state, timedOut ? 'SEGMENT_TIME_LIMIT' : 'STOPPED', now)
}

function completeCard(material: MathRestudyMaterial, state: State, now: number, submitted: Command | null, reloaded: boolean) {
  const record = activeRound(state)
  const round = materialRound(material, state)
  const initial = state.phase === 'initial'
  const duration = initial ? material.initial_learning_ms_per_card : round.restudy_ms_per_card
  const elapsed = now - state.phaseStartedAt
  const interrupted = reloaded || submitted?.kind === 'interrupt' || elapsed >= 2 * duration
    || (!submitted && elapsed >= duration)
  if (!interrupted && submitted?.kind !== 'completeCard') {
    if (submitted) return invalid()
    return
  }
  if (submitted?.kind === 'completeCard' && (submitted.cardToken !== cardToken(state) || elapsed < duration)) return invalid()
  const visible = submitted?.kind === 'completeCard' ? submitted.visibleMs : 0
  const valid = !interrupted && visible === duration
  const exposures = initial ? record.initial : record.restudy
  exposures.push({ cardIndex: selectedCard(state), serverElapsedMs: elapsed, clientVisibleMs: visible, foreground: !interrupted,
    interrupted: !valid })
  if (!valid) {
    if (initial) record.learningExposureValid = false
    else record.restudyExposureValid = false
  }
  const last = state.position + 1 === (initial ? round.learning_cards.length : round.self_select_count)
  if (last || !valid) enter(state, initial ? 'pretest' : 'posttest', now)
  else enter(state, state.phase, now, state.position + 1)
}

function recordAnswer(material: MathRestudyMaterial, state: State, now: number, submitted: Command | null) {
  const record = activeRound(state)
  const round = materialRound(material, state)
  const pretest = state.phase === 'pretest'
  const questions = pretest ? round.pretest : round.posttest
  const question = questions[state.position]
  if (submitted && ((submitted.kind !== 'answer' && submitted.kind !== 'skip') || submitted.itemId !== question.item_id)) return invalid()
  const elapsed = now - state.phaseStartedAt
  if (!submitted && elapsed < material.maximum_item_ms) return
  const timedOut = elapsed >= material.maximum_item_ms
  const optionKey = !timedOut && submitted?.kind === 'answer' ? submitted.optionKey : null
  const response: MathRestudyResponse = { itemId: question.item_id, optionKey, elapsedMs: Math.min(elapsed, material.maximum_item_ms),
    status: timedOut ? 'TIMEOUT' : optionKey ? 'ANSWERED' : 'SKIPPED' }
  const rows = pretest ? record.pre : record.post
  rows.push(response)
  if (rows.length < questions.length) enter(state, state.phase, now, rows.length)
  else if (pretest) enter(state, 'feedback', now)
  else {
    record.completed = true
    record.endedAt = now
    if (record.round === 1) enter(state, 'round_break', now)
    else finish(state, 'COMPLETED', now)
  }
}

function feedbackEntry(material: MathRestudyMaterial, state: State, requestedRound: 1 | 2, id: string) {
  const record = activeRound(state)
  const round = materialRound(material, state)
  if (requestedRound !== record?.round || !round) throw new MathRestudyFeedbackError('FEEDBACK_UNAVAILABLE')
  const index = round.pretest.findIndex(item => item.item_id === id)
  if (index < 0) throw new MathRestudyFeedbackError('FEEDBACK_UNAVAILABLE')
  if (state.phase === 'pretest' || state.phase === 'initial')
    throw new MathRestudyFeedbackError('PRETEST_NOT_COMPLETE')
  if (state.phase !== 'feedback' || record.pre.length !== round.pretest.length)
    throw new MathRestudyFeedbackError('FEEDBACK_CLOSED')
  return { record, index, item: round.pretest[index] }
}

export function projectMathRestudyFeedback(material: MathRestudyMaterial, raw: unknown, request: MathRestudyFeedbackOpened, now: number) {
  const state = mathRestudyStateSchema.safeParse(raw)
  if (!state.success) throw new MathRestudyFeedbackError('FEEDBACK_CLOSED')
  const { record, index, item } = feedbackEntry(material, state.data, request.round, request.itemId)
  if (now - record.startedAt >= material.phase_break_policy.per_round_segment_limit_ms)
    throw new MathRestudyFeedbackError('FEEDBACK_CLOSED')
  const response = record.pre[index]
  return { phase: 'mathRestudyFeedbackDetail' as const, round: request.round, itemId: request.itemId, ruleId: item.rule_id,
    selectedText: item.options.find(option => option.key === response.optionKey)?.text ?? null,
    status: response.status, correctText: item.answer_text }
}

export function isCurrentMathRestudyCard(material: MathRestudyMaterial, raw: unknown, token: string, now: number) {
  const parsed = mathRestudyStateSchema.safeParse(raw)
  if (!parsed.success) return false
  const state = parsed.data
  if (state.phase !== 'initial' && state.phase !== 'restudy') return false
  const duration = state.phase === 'initial' ? material.initial_learning_ms_per_card : materialRound(material, state).restudy_ms_per_card
  return cardToken(state) === token && now - state.phaseStartedAt < duration
    && now - activeRound(state).startedAt < material.phase_break_policy.per_round_segment_limit_ms
}

function project(material: MathRestudyMaterial, state: State, now: number) {
  if (state.phase === 'finished') return null
  if (state.phase === 'practice') return { phase: 'mathRestudyPractice' as const, index: state.position + 1,
    count: material.practice.length, item: projectMathLearningItem(material.practice[state.position]) }
  if (state.phase === 'practiceFeedback') {
    const item = material.practice[state.position]
    return { phase: 'mathRestudyPracticeFeedback' as const, correct: state.practiceCorrect,
      correctText: item.options.find(option => option.key === item.answer_key)!.text }
  }
  if (state.phase === 'instructions' || state.phase === 'round_ready' || state.phase === 'round_break')
    return { phase: 'mathRestudyControl' as const, step: state.phase }
  const round = materialRound(material, state)
  const record = activeRound(state)
  const elapsed = now - state.phaseStartedAt
  const remainingSegmentMs = Math.max(0, material.phase_break_policy.per_round_segment_limit_ms - (now - record.startedAt))
  if (state.phase === 'initial' || state.phase === 'restudy') {
    const index = selectedCard(state)
    const card = round.learning_cards[index]
    const initial = state.phase === 'initial'
    const duration = initial ? material.initial_learning_ms_per_card : round.restudy_ms_per_card
    return { phase: 'mathRestudyStudy' as const, round: round.round, index: state.position + 1,
      count: initial ? round.learning_cards.length : round.self_select_count, initial, cardToken: cardToken(state),
      card: { ruleId: card.rule_id, title: card.title, instruction: card.instruction, rule: card.rule_text, examples: card.examples },
      remainingMs: Math.min(remainingSegmentMs, Math.max(0, duration - elapsed)), duration }
  }
  if (state.phase === 'pretest' || state.phase === 'posttest') {
    const items = state.phase === 'pretest' ? round.pretest : round.posttest
    return { phase: 'mathRestudyQuestion' as const, step: state.phase, round: round.round, count: items.length, index: state.position + 1,
      item: projectMathLearningItem(items[state.position]),
      remainingMs: Math.min(remainingSegmentMs, Math.max(0, material.maximum_item_ms - elapsed)) }
  }
  return { phase: 'mathRestudyFeedback' as const, round: round.round, condition: round.condition, count: round.self_select_count,
    rows: round.pretest.map((item, index) => ({ itemId: item.item_id, ruleId: item.rule_id, index,
      status: record.pre[index].status })), remainingMs: remainingSegmentMs }
}

export function advanceMathRestudy(material: MathRestudyMaterial, bindingHash: string, timeZone: string,
  action: ControlledStepCommand, raw: Record<string, unknown> | undefined, now: number) {
  if (!raw) {
    if (action.type !== 'start') return invalid()
    const state: State = { version: 1, bindingHash, timeZone, phase: 'instructions', endReason: null, startsAt: now, lastAt: now,
      phaseStartedAt: now, position: 0, practiceCorrect: false, rounds: [] }
    return { state, view: project(material, state, now) }
  }
  const state = mathRestudyStateSchema.parse(raw)
  if (state.bindingHash !== bindingHash || state.timeZone !== timeZone || now < state.lastAt)
    throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  state.lastAt = now
  if (state.phase === 'finished') return invalid()
  const submitted = action.type === 'commit' ? command.parse(action.command) : null
  const round = activeRound(state)
  const active = round && !round.completed
  const timedOut = active && now - round.startedAt >= material.phase_break_policy.per_round_segment_limit_ms
  if (submitted?.kind === 'viewFeedback') {
    const { record } = feedbackEntry(material, state, submitted.round, submitted.itemId)
    if (timedOut) throw new MathRestudyFeedbackError('FEEDBACK_CLOSED')
    if (!record.feedbackViews.some(view => view.itemId === submitted.itemId))
      record.feedbackViews.push({ itemId: submitted.itemId, viewedAt: now })
    const view: MathRestudyFeedbackOpened = { phase: 'mathRestudyFeedbackOpened', round: submitted.round, itemId: submitted.itemId }
    return { state, view }
  }
  if (timedOut || submitted?.kind === 'stop') closeEarly(material, state, now, timedOut)
  else if (state.phase === 'instructions' && submitted?.kind === 'startPractice') enter(state, 'practice', now)
  else if (state.phase === 'practice' && submitted?.kind === 'answer') {
    const item = material.practice[state.position]
    if (submitted.itemId !== item.item_id || !item.options.some(option => option.key === submitted.optionKey)) return invalid()
    state.practiceCorrect = submitted.optionKey === item.answer_key
    enter(state, 'practiceFeedback', now, state.position)
  } else if (state.phase === 'practiceFeedback' && submitted?.kind === 'nextPractice')
    enter(state, state.position + 1 === material.practice.length ? 'round_ready' : 'practice', now, state.position + 1)
  else if (state.phase === 'round_ready' && submitted?.kind === 'beginRound') startRound(state, 1, now)
  else if (state.phase === 'round_break' && submitted?.kind === 'resumeRound') startRound(state, 2, now)
  else if (state.phase === 'initial' || state.phase === 'restudy') completeCard(material, state, now, submitted, action.type === 'start')
  else if (state.phase === 'pretest' || state.phase === 'posttest') recordAnswer(material, state, now, submitted)
  else if (state.phase === 'feedback' && submitted?.kind === 'startRestudy') {
    if (submitted.round !== round.round) throw new MathRestudyFeedbackError('FEEDBACK_UNAVAILABLE')
    const config = materialRound(material, state)
    if (config.condition === 'assigned' && submitted.indices) return invalid()
    const selection = config.condition === 'assigned' ? config.assigned_indices_zero_based : submitted.indices
    if (!selection || new Set(selection).size !== config.self_select_count) return invalid()
    round.selected = [...selection]
    enter(state, 'restudy', now)
  } else if (submitted) return invalid()
  return { state, view: project(material, state, now) }
}
