import { z } from 'zod'
import type { ControlledStepCommand } from '../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { mathLearningDecision, projectMathLearningItem, type MathReengagementMaterial } from './learning-materials'

const key = z.string().min(1)
const option = z.enum(['A', 'B', 'C', 'D'])
const ms = z.number().int().nonnegative()
const endReason = z.enum(['COMPLETED', 'STOPPED', 'PRACTICE_NOT_UNDERSTOOD'])
const activePhase = z.enum(['instructions', 'practice', 'practiceFeedback', 'practiceReview', 'first', 'errorChoice', 'retry', 'feedback'])
const response = z.object({
  outcome: z.enum(['ANSWERED', 'SKIPPED', 'TIMEOUT', 'INTERRUPTED']),
  optionKey: option.nullable(), elapsedMs: ms,
}).strict().refine(row => (row.outcome === 'ANSWERED') === (row.optionKey !== null))
const record = z.object({ itemId: key, first: response,
  decision: mathLearningDecision.nullable(), retry: response.nullable(),
}).strict()
export const mathReengageStateSchema = z.object({
  version: z.literal(1), bindingHash: key,
  phase: z.enum([...activePhase.options, 'paused', 'finished']),
  resumePhase: activePhase.nullable(), endReason: endReason.nullable(),
  startsAt: ms, lastAt: ms, phaseStartedAt: ms, carriedMs: ms,
  practiceAttempt: z.union([z.literal(1), z.literal(2)]), practiceIndex: z.number().int().min(0).max(2),
  practiceChoice: option.nullable(), trials: z.array(record).max(6),
}).strict()
type State = z.infer<typeof mathReengageStateSchema>
type Phase = State['phase']
type Response = z.infer<typeof response>

const command = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['practice', 'next', 'beginFormal', 'repeatPractice', 'cannotContinue',
    'pause', 'resume', 'stop']) }).strict(),
  z.object({ kind: z.literal('answer'), itemId: key, optionKey: option }).strict(),
  z.object({ kind: z.enum(['skip', 'timeout']), itemId: key }).strict(),
  z.object({ kind: z.literal('choose'), itemId: key, selection: mathLearningDecision }).strict(),
])
const timedPhases: Phase[] = ['first', 'retry']
const invalid = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

function setPhase(state: State, phase: Phase, now: number) {
  return { ...state, phase, lastAt: now, phaseStartedAt: now, carriedMs: 0 }
}

function close(state: State, reason: z.infer<typeof endReason>, now: number): State {
  return { ...setPhase(state, 'finished', now), endReason: reason, resumePhase: null }
}

const elapsed = (state: State, now: number) => state.carriedMs + (state.phase === 'paused' ? 0 : now - state.phaseStartedAt)
const current = (material: MathReengagementMaterial, state: State) =>
  material.items[state.phase === 'first' || (state.phase === 'paused' && state.resumePhase === 'first')
    ? state.trials.length : state.trials.length - 1]

function recordResponse(material: MathReengagementMaterial, state: State, result: Response, now: number) {
  const item = current(material, state)
  if (!item) return invalid()
  const first = state.phase === 'first' || state.phase === 'paused' && state.resumePhase === 'first'
  const prior = state.trials[state.trials.length - 1]
  if (!first && (!prior || prior.itemId !== item.item_id || prior.retry || prior.decision === 'skip' || !prior.decision)) return invalid()
  const record = first ? { itemId: item.item_id, first: result, decision: null, retry: null } : { ...prior!, retry: result }
  const trials = first ? [...state.trials, record] : [...state.trials.slice(0, -1), record]
  const error = first && result.outcome === 'ANSWERED' && result.optionKey !== item.answer_key
  return { ...setPhase(state, error ? 'errorChoice' : 'feedback', now), trials }
}

function apply(material: MathReengagementMaterial, state: State, action: z.infer<typeof command>, now: number): State {
  if (state.phase === 'finished') return invalid()
  if (action.kind === 'stop') {
    const phase = state.resumePhase ?? state.phase
    const partial = timedPhases.includes(phase)
      ? recordResponse(material, state, { outcome: elapsed(state, now) >= material.maximum_item_ms ? 'TIMEOUT' : 'INTERRUPTED',
        optionKey: null, elapsedMs: Math.min(elapsed(state, now), material.maximum_item_ms) }, now)
      : state
    return close(partial, 'STOPPED', now)
  }
  if (state.phase !== 'paused' && action.kind === 'pause') return {
    ...state, phase: 'paused', resumePhase: state.phase, carriedMs: elapsed(state, now), lastAt: now,
  }
  if (state.phase === 'paused' && action.kind === 'resume' && state.resumePhase) return {
    ...state, phase: state.resumePhase, phaseStartedAt: now, lastAt: now, resumePhase: null,
  }
  if (state.phase === 'instructions' && action.kind === 'practice') return setPhase(state, 'practice', now)
  if (state.phase === 'practice' && (action.kind === 'answer' || action.kind === 'skip')) {
    const item = material.practice[state.practiceIndex]
    if (!item || item.item_id !== action.itemId) return invalid()
    return { ...setPhase(state, 'practiceFeedback', now), practiceIndex: state.practiceIndex + 1,
      practiceChoice: action.kind === 'answer' ? action.optionKey : null }
  }
  if (state.phase === 'practiceFeedback' && action.kind === 'next') return setPhase(state,
    state.practiceIndex === material.practice.length ? 'practiceReview' : 'practice', now)
  if (state.phase === 'practiceReview') {
    if (action.kind === 'beginFormal') return setPhase(state, 'first', now)
    if (action.kind === 'repeatPractice' && state.practiceAttempt === 1)
      return { ...setPhase(state, 'practice', now), practiceAttempt: 2, practiceIndex: 0, practiceChoice: null }
    if (action.kind === 'cannotContinue' && state.practiceAttempt === 2) return close(state, 'PRACTICE_NOT_UNDERSTOOD', now)
  }
  if (state.phase === 'feedback' && action.kind === 'next')
    return state.trials.length === material.items.length ? close(state, 'COMPLETED', now) : setPhase(state, 'first', now)
  const item = current(material, state)
  if (!item || !('itemId' in action) || action.itemId !== item.item_id) return invalid()
  if (state.phase === 'errorChoice' && action.kind === 'choose') {
    const latest = state.trials[state.trials.length - 1]!
    const trials = [...state.trials.slice(0, -1), { ...latest, decision: action.selection }]
    return { ...setPhase(state, action.selection === 'skip' ? 'feedback' : 'retry', now), trials }
  }
  if (!timedPhases.includes(state.phase) || action.kind === 'choose') return invalid()
  const time = elapsed(state, now)
  if (action.kind === 'timeout' && time < material.maximum_item_ms) return invalid()
  if (time >= material.maximum_item_ms) return recordResponse(material, state,
    { outcome: 'TIMEOUT', optionKey: null, elapsedMs: material.maximum_item_ms }, now)
  if (action.kind === 'answer') return recordResponse(material, state, { outcome: 'ANSWERED', optionKey: action.optionKey, elapsedMs: time }, now)
  if (action.kind === 'skip') return recordResponse(material, state, { outcome: 'SKIPPED', optionKey: null, elapsedMs: time }, now)
  return invalid()
}

function project(material: MathReengagementMaterial, state: State, now: number) {
  if (state.phase === 'finished') return null
  const item = current(material, state)
  const latest = state.trials[state.trials.length - 1]
  if (state.phase === 'errorChoice' && item) return { phase: 'mathReengageDecision' as const,
    itemId: item.item_id, message: material.error_feedback, choices: material.choice_options }
  if (state.phase === 'first' || state.phase === 'retry' || state.phase === 'practice') {
    const practice = state.phase === 'practice'
    const visible = practice ? material.practice[state.practiceIndex] : item
    if (!visible) return invalid()
    return { phase: 'mathReengageItem' as const, practice, retry: state.phase === 'retry',
      index: practice ? state.practiceIndex + 1 : state.phase === 'first' ? state.trials.length + 1 : state.trials.length,
      count: practice ? material.practice.length : material.items.length,
      item: projectMathLearningItem(visible),
      remainingMs: practice ? null : Math.max(0, material.maximum_item_ms - elapsed(state, now)),
      ...(state.phase === 'retry' && latest?.decision === 'hint_retry' ? { hint: item!.hint } : {}),
    }
  }
  const practice = state.phase === 'practiceFeedback' ? material.practice[state.practiceIndex - 1] : null
  return {
    phase: 'mathReengageControl' as const,
    step: state.phase, canRetry: state.practiceAttempt === 1,
    ...(practice ? { message: practice.rationale } : {}),
    ...(state.phase === 'feedback' ? { message: (latest?.retry ?? latest?.first)?.outcome === 'TIMEOUT'
      ? material.timeout_feedback : material.correct_feedback } : {}),
  }
}

export function advanceMathReengagement(material: MathReengagementMaterial, bindingHash: string, action: ControlledStepCommand,
  stored: Record<string, unknown> | undefined, now: number) {
  let state: State
  if (!stored) {
    if (action.type !== 'start') return invalid()
    state = { version: 1, bindingHash, phase: 'instructions', resumePhase: null, endReason: null,
      startsAt: now, lastAt: now, phaseStartedAt: now, carriedMs: 0, practiceAttempt: 1, practiceIndex: 0, practiceChoice: null, trials: [] }
  } else {
    state = mathReengageStateSchema.parse(stored)
    if (state.bindingHash !== bindingHash || state.lastAt > now) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    if (action.type === 'commit') {
      const submitted = command.parse(action.command)
      if (timedPhases.includes(state.phase) && elapsed(state, now) >= material.maximum_item_ms
        && submitted.kind !== 'answer' && submitted.kind !== 'skip' && submitted.kind !== 'timeout' && submitted.kind !== 'stop') {
        state = recordResponse(material, state, { outcome: 'TIMEOUT', optionKey: null, elapsedMs: material.maximum_item_ms }, now)
      } else state = apply(material, state, submitted, now)
    } else if (timedPhases.includes(state.phase) && elapsed(state, now) >= material.maximum_item_ms) {
      state = recordResponse(material, state, { outcome: 'TIMEOUT', optionKey: null, elapsedMs: material.maximum_item_ms }, now)
    }
    state = { ...state, lastAt: now }
  }
  return { state, view: project(material, state, now) }
}

export function scoreMathReengagement(material: MathReengagementMaterial, rows: readonly z.infer<typeof record>[]) {
  let errorOpportunities = 0, reengaged = 0, hintChosen = 0, validRetryResponses = 0, retryCorrect = 0
  let firstValid = 0, firstCorrect = 0
  rows.forEach((row, i) => {
    const item = material.items[i]
    if (item?.item_id !== row.itemId || row.first.elapsedMs > material.maximum_item_ms
      || (row.retry?.elapsedMs ?? 0) > material.maximum_item_ms) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const validFirst = row.first.outcome === 'ANSWERED'
    const correctFirst = validFirst && row.first.optionKey === item.answer_key
    firstValid += Number(validFirst)
    firstCorrect += Number(correctFirst)
    const error = validFirst && !correctFirst
    if ((!error && (row.decision || row.retry)) || (row.retry && (!row.decision || row.decision === 'skip')))
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    if (!error) return
    errorOpportunities++
    if (row.decision === 'retry' || row.decision === 'hint_retry') reengaged++
    if (row.decision === 'hint_retry') hintChosen++
    if (row.retry?.outcome === 'ANSWERED') {
      validRetryResponses++
      retryCorrect += Number(row.retry.optionKey === item.answer_key)
    }
  })
  return {
    planned: material.items.length, firstValid, firstCorrect, errorOpportunities, reengaged, hintChosen, validRetryResponses, retryCorrect,
    reengageRate: errorOpportunities >= material.minimum_error_opportunities_for_rate ? reengaged / errorOpportunities : null,
    retryAccuracy: validRetryResponses >= material.minimum_retry_responses_for_accuracy ? retryCorrect / validRetryResponses : null,
  }
}
