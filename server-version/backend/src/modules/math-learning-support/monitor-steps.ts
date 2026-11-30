import { z } from 'zod'
import { rankArea } from '../cognitive/block-activities/protocol'
import type { ControlledStepCommand } from '../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { projectMathLearningItem, type MathMonitorMaterial } from './learning-materials'

const id = z.string().min(1)
const option = z.enum(['A', 'B', 'C', 'D'])
const ms = z.number().int().nonnegative()
const answerStatus = z.enum(['ANSWERED', 'SKIPPED', 'TIMEOUT', 'INTERRUPTED'])
const probability = z.number().int().min(0).max(100)
const judgment = z.object({ value: probability.nullable(), status: answerStatus, elapsedMs: ms }).strict()
  .refine(row => (row.value !== null) === (row.status === 'ANSWERED'))
const answer = z.object({ optionKey: option.nullable(), status: answerStatus, elapsedMs: ms }).strict()
  .refine(row => (row.optionKey !== null) === (row.status === 'ANSWERED'))
const itemResult = z.object({ itemId: id, judgment, answer: answer.nullable() }).strict()
const phase = z.enum(['instructions', 'practice', 'practiceFeedback', 'practiceReview', 'study', 'rest', 'judgment', 'answer', 'paused', 'finished'])
const resumable = z.enum(['instructions', 'practice', 'practiceFeedback', 'practiceReview', 'rest', 'judgment', 'answer'])
const endReason = z.enum(['COMPLETED', 'STOPPED', 'PRACTICE_NOT_UNDERSTOOD'])
export const mathMonitorStateSchema = z.object({
  version: z.literal(1), bindingHash: id, phase, resumePhase: resumable.nullable(), endReason: endReason.nullable(),
  startsAt: ms, lastAt: ms, phaseStartedAt: ms, carriedMs: ms, exposureValid: z.boolean(),
  studyIndex: z.number().int().min(0).max(8), practiceIndex: z.number().int().min(0).max(2),
  practiceCorrect: z.number().int().min(0).max(2), lastPracticeCorrect: z.boolean(),
  practiceAttempt: z.union([z.literal(1), z.literal(2)]), rows: z.array(itemResult).max(8),
}).strict()
type State = z.infer<typeof mathMonitorStateSchema>
type Phase = State['phase']
type Judgment = z.infer<typeof judgment>
type Answer = z.infer<typeof answer>
const command = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['practice', 'next', 'beginStudy', 'repeatPractice', 'cannotContinue', 'interrupt', 'pause', 'resume', 'stop']) }).strict(),
  z.object({ kind: z.literal('judge'), itemId: id, value: probability }).strict(),
  z.object({ kind: z.literal('answer'), itemId: id, optionKey: option }).strict(),
  z.object({ kind: z.enum(['skipJudgment', 'skipAnswer']), itemId: id }).strict(),
])

const invalid = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }
const elapsed = (state: State, now: number) => state.carriedMs + (state.phase === 'paused' ? 0 : now - state.phaseStartedAt)
const enter = (state: State, phase: Phase, now: number): State => ({ ...state, phase, phaseStartedAt: now, lastAt: now, carriedMs: 0 })
const close = (state: State, reason: z.infer<typeof endReason>, now: number): State =>
  ({ ...enter(state, 'finished', now), resumePhase: null, endReason: reason })
const current = (material: MathMonitorMaterial, state: State) =>
  material.test_items[(state.resumePhase ?? state.phase) === 'answer' ? state.rows.length - 1 : state.rows.length]

function recordJudgment(material: MathMonitorMaterial, state: State, response: Judgment, now: number) {
  const item = current(material, state)
  if (!item) return invalid()
  return { ...enter(state, 'answer', now), rows: [...state.rows, { itemId: item.item_id, judgment: response, answer: null }] }
}
function recordAnswer(material: MathMonitorMaterial, state: State, response: Answer, now: number) {
  const row = state.rows[state.rows.length - 1]
  if (!row || row.answer) return invalid()
  const next = { ...state, rows: [...state.rows.slice(0, -1), { ...row, answer: response }] }
  return next.rows.length === material.test_items.length ? close(next, 'COMPLETED', now) : enter(next, 'judgment', now)
}

function apply(material: MathMonitorMaterial, state: State, submitted: z.infer<typeof command>, now: number): State {
  if (state.phase === 'finished') return invalid()
  const active = state.resumePhase ?? state.phase
  if (submitted.kind === 'stop') {
    const time = elapsed(state, now)
    const kept = active === 'judgment' ? recordJudgment(material, state, { value: null,
      status: time >= material.maximum_judgment_ms ? 'TIMEOUT' : 'INTERRUPTED', elapsedMs: Math.min(time, material.maximum_judgment_ms) }, now)
      : active === 'answer' ? recordAnswer(material, state, { optionKey: null,
        status: time >= material.maximum_item_ms ? 'TIMEOUT' : 'INTERRUPTED', elapsedMs: Math.min(time, material.maximum_item_ms) }, now)
        : state
    return close({ ...kept, exposureValid: state.exposureValid && state.studyIndex === material.learning_cards.length }, 'STOPPED', now)
  }
  if (state.phase === 'study' && (submitted.kind === 'interrupt' || submitted.kind === 'pause'))
    return enter({ ...state, exposureValid: false }, 'rest', now)
  if (submitted.kind === 'pause' && state.phase !== 'paused' && state.phase !== 'study')
    return { ...state, resumePhase: state.phase, phase: 'paused', carriedMs: elapsed(state, now), lastAt: now }
  if (state.phase === 'paused' && state.resumePhase && submitted.kind === 'resume')
    return { ...state, phase: state.resumePhase, resumePhase: null, phaseStartedAt: now, lastAt: now }
  if (state.phase === 'instructions' && submitted.kind === 'practice') return enter(state, 'practice', now)
  if (state.phase === 'practice' && submitted.kind === 'answer') {
    const question = material.practice[state.practiceIndex]
    if (question?.item_id !== submitted.itemId || !question.options.some(option => option.key === submitted.optionKey)) return invalid()
    const correct = question.answer_key === submitted.optionKey
    return { ...enter(state, 'practiceFeedback', now), lastPracticeCorrect: correct,
      practiceIndex: state.practiceIndex + 1, practiceCorrect: state.practiceCorrect + Number(correct) }
  }
  if (state.phase === 'practiceFeedback' && submitted.kind === 'next')
    return enter(state, state.practiceIndex === material.practice.length ? 'practiceReview' : 'practice', now)
  if (state.phase === 'practiceReview') {
    if (submitted.kind === 'beginStudy' && state.practiceCorrect === material.practice.length) return enter(state, 'study', now)
    if (submitted.kind === 'repeatPractice' && state.practiceAttempt === 1) return { ...enter(state, 'practice', now),
      practiceAttempt: 2, practiceIndex: 0, practiceCorrect: 0, lastPracticeCorrect: false }
    if (submitted.kind === 'cannotContinue' && state.practiceAttempt === 2 && state.practiceCorrect < material.practice.length)
      return close({ ...state, exposureValid: false }, 'PRACTICE_NOT_UNDERSTOOD', now)
  }
  const item = current(material, state)
  if (!item || !('itemId' in submitted) || submitted.itemId !== item.item_id) return invalid()
  if (state.phase === 'judgment' && (submitted.kind === 'judge' || submitted.kind === 'skipJudgment')) {
    if (submitted.kind === 'judge' && !material.probability_options.includes(submitted.value)) return invalid()
    return recordJudgment(material, state, { value: submitted.kind === 'judge' ? submitted.value : null,
      status: submitted.kind === 'judge' ? 'ANSWERED' : 'SKIPPED', elapsedMs: elapsed(state, now) }, now)
  }
  if (state.phase === 'answer' && (submitted.kind === 'answer' || submitted.kind === 'skipAnswer'))
    return recordAnswer(material, state, { optionKey: submitted.kind === 'answer' ? submitted.optionKey : null,
      status: submitted.kind === 'answer' ? 'ANSWERED' : 'SKIPPED', elapsedMs: elapsed(state, now) }, now)
  return invalid()
}

function project(material: MathMonitorMaterial, state: State, now: number) {
  if (state.phase === 'finished') return null
  if (state.phase === 'study') {
    const card = material.learning_cards[state.studyIndex]
    return { phase: 'mathMonitorStudy' as const, index: state.studyIndex + 1, count: material.learning_cards.length,
      card: { ruleId: card.rule_id, title: card.title, instruction: card.instruction, rule: card.rule_text, examples: card.examples },
      remainingMs: Math.max(0, material.learning_ms_per_card - elapsed(state, now)) }
  }
  if (state.phase === 'rest') return { phase: 'mathMonitorRest' as const, interrupted: !state.exposureValid,
    remainingMs: Math.max(0, material.rest_ms - elapsed(state, now)) }
  if (state.phase === 'judgment' || state.phase === 'answer' || state.phase === 'practice') {
    const item = current(material, state)
    if (state.phase === 'judgment') return { phase: 'mathMonitorJudgment' as const, itemId: item.item_id,
      ruleId: item.rule_id, prompt: material.judgment_prompt, options: material.probability_options, index: state.rows.length + 1,
      count: material.test_items.length, remainingMs: Math.max(0, material.maximum_judgment_ms - elapsed(state, now)) }
    const practice = state.phase === 'practice'
    return { phase: 'mathMonitorAnswer' as const, practice, item: projectMathLearningItem(practice ? material.practice[state.practiceIndex] : item),
      index: practice ? state.practiceIndex + 1 : state.rows.length, count: practice ? material.practice.length : material.test_items.length,
      remainingMs: practice ? null : Math.max(0, material.maximum_item_ms - elapsed(state, now)) }
  }
  return { phase: 'mathMonitorControl' as const, step: state.phase, canRetry: state.practiceAttempt === 1,
    ready: state.practiceCorrect === material.practice.length,
    ...(state.phase === 'practiceFeedback' ? { correct: state.lastPracticeCorrect } : {}) }
}

export function advanceMathMonitor(material: MathMonitorMaterial, bindingHash: string, action: ControlledStepCommand,
  stored: Record<string, unknown> | undefined, now: number) {
  let state: State
  if (!stored) {
    if (action.type !== 'start') return invalid()
    state = { version: 1, bindingHash, phase: 'instructions', resumePhase: null, endReason: null,
      startsAt: now, lastAt: now, phaseStartedAt: now, carriedMs: 0, exposureValid: true, studyIndex: 0,
      practiceIndex: 0, practiceCorrect: 0, lastPracticeCorrect: false, practiceAttempt: 1, rows: [] }
  } else {
    state = mathMonitorStateSchema.parse(stored)
    if (state.bindingHash !== bindingHash || state.lastAt > now) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const time = elapsed(state, now)
    const submitted = action.type === 'commit' ? command.parse(action.command) : null
    if (submitted && 'itemId' in submitted && (state.phase === 'judgment' || state.phase === 'answer')) {
      const kindMatches = state.phase === 'judgment' ? submitted.kind === 'judge' || submitted.kind === 'skipJudgment'
        : submitted.kind === 'answer' || submitted.kind === 'skipAnswer'
      if (!kindMatches || submitted.itemId !== current(material, state)?.item_id) return invalid()
    }
    if (state.phase === 'study' && action.type === 'start')
      state = enter({ ...state, exposureValid: false }, 'rest', now)
    else if (state.phase === 'study' && !submitted && time >= material.learning_ms_per_card) {
      if (time >= 2 * material.learning_ms_per_card) state = enter({ ...state, exposureValid: false }, 'rest', now)
      else {
        const studyIndex = state.studyIndex + 1
        state = enter({ ...state, studyIndex }, studyIndex === material.learning_cards.length ? 'rest' : 'study', now)
      }
    } else if (state.phase === 'rest' && !submitted && time >= material.rest_ms) state = enter(state, 'judgment', now)
    else if (state.phase === 'judgment' && submitted?.kind !== 'stop' && time >= material.maximum_judgment_ms)
      state = recordJudgment(material, state, { value: null, status: 'TIMEOUT', elapsedMs: material.maximum_judgment_ms }, now)
    else if (state.phase === 'answer' && submitted?.kind !== 'stop' && time >= material.maximum_item_ms)
      state = recordAnswer(material, state, { optionKey: null, status: 'TIMEOUT', elapsedMs: material.maximum_item_ms }, now)
    else if (submitted) state = apply(material, state, submitted, now)
    state = { ...state, lastAt: now }
  }
  return { state, view: project(material, state, now) }
}

export function scoreMathMonitor(material: MathMonitorMaterial, rows: readonly z.infer<typeof itemResult>[], exposureValid: boolean) {
  const pairs: Array<{ p: number; correct: boolean; index: number }> = []
  let validAnswers = 0, correctAnswers = 0
  rows.forEach((row, index) => {
    const item = material.test_items[index]
    const guess = row.judgment.value
    if (item?.item_id !== row.itemId || (guess !== null && !material.probability_options.includes(guess))
      || row.judgment.elapsedMs > material.maximum_judgment_ms || (row.answer?.elapsedMs ?? 0) > material.maximum_item_ms)
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    if (row.answer?.status !== 'ANSWERED') return
    validAnswers++
    const correct = row.answer.optionKey === item.answer_key
    correctAnswers += Number(correct)
    if (guess !== null) pairs.push({ p: guess / 100, correct, index: index + 1 })
  })
  const pairedN = pairs.length
  const ready = exposureValid && pairedN >= material.minimum_paired_items
  const errors = pairs.map(row => row.p - Number(row.correct))
  const positives = pairs.filter(row => row.correct).map(row => row.p)
  const negatives = pairs.filter(row => !row.correct).map(row => row.p)
  return {
    validAnswers, correctAnswers, pairedN, planned: material.test_items.length, exposureValid: Number(exposureValid),
    examples: pairs.slice(0, 2),
    accuracy: validAnswers ? correctAnswers / validAnswers : null,
    brier: ready ? errors.reduce((total, error) => total + error ** 2, 0) / pairedN : null,
    biasPP: ready ? 100 * errors.reduce((total, error) => total + error, 0) / pairedN : null,
    absoluteErrorPP: ready ? 100 * errors.reduce((total, error) => total + Math.abs(error), 0) / pairedN : null,
    auc: ready && positives.length && negatives.length ? rankArea(positives, negatives) : null,
  }
}
