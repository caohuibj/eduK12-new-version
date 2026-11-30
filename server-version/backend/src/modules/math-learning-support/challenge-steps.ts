import { z } from 'zod'
import type { ControlledStepCommand } from '../student-development/controlled-checkpoint'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { calibrateMathChallenge, mathChallengeResponseSchema, mathChallengeRoundSchema } from './challenge-scoring'
import { projectMathLearningItem, type MathChallengeMaterial } from './learning-materials'

const id = z.string().min(1)
const option = z.enum(['A', 'B', 'C', 'D'])
const ms = z.number().int().nonnegative()
const phase = z.enum(['instructions', 'practice', 'practiceFeedback', 'practiceReview', 'calibration', 'calibrationComplete', 'offer', 'execute', 'executionFeedback'])
const ended = z.enum(['COMPLETED', 'STOPPED', 'PRACTICE_NOT_UNDERSTOOD', 'CALIBRATION_INCOMPLETE', 'NO_CALIBRATED_CONTRAST'])
export const mathChallengeStateSchema = z.object({
  version: z.literal(1), bindingHash: id, phase: z.enum([...phase.options, 'paused', 'finished']),
  resumePhase: phase.nullable(), endReason: ended.nullable(), startsAt: ms, lastAt: ms, phaseStartedAt: ms, carriedMs: ms,
  practiceAttempt: z.union([z.literal(1), z.literal(2)]), practiceIndex: z.number().int().min(0).max(2),
  calibration: z.array(mathChallengeResponseSchema).max(12), rounds: z.array(mathChallengeRoundSchema).max(12),
}).strict()
type State = z.infer<typeof mathChallengeStateSchema>
type Answer = z.infer<typeof mathChallengeResponseSchema>
type Round = z.infer<typeof mathChallengeRoundSchema>
type Phase = State['phase']

const command = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['practice', 'next', 'beginFormal', 'repeatPractice', 'cannotContinue', 'pause', 'resume', 'stop',
    'skipOffer', 'considerOffer']) }).strict(),
  z.object({ kind: z.literal('answer'), itemId: id, optionKey: option }).strict(),
  z.object({ kind: z.literal('skip'), itemId: id }).strict(),
  z.object({ kind: z.literal('chooseOffer'), round: z.number().int().min(1).max(12), side: z.enum(['left', 'right']) }).strict(),
])
const invalid = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }
const elapsed = (state: State, now: number) => state.carriedMs + (state.phase === 'paused' ? 0 : now - state.phaseStartedAt)
const timed = (state: State) => ['calibration', 'execute'].includes(state.resumePhase ?? state.phase)
const enter = (state: State, phase: Phase, now: number): State => ({
  ...state, phase, lastAt: now, phaseStartedAt: now, carriedMs: 0,
})
const finish = (state: State, endReason: z.infer<typeof ended>, now: number) =>
  ({ ...enter(state, 'finished', now), endReason, resumePhase: null })

function currentItem(material: MathChallengeMaterial, state: State) {
  const active = state.resumePhase ?? state.phase
  if (active === 'practice') return material.practice[state.practiceIndex]
  if (active === 'calibration') return material.calibration[state.calibration.length]
  const recent = state.rounds[state.rounds.length - 1]
  const contrast = calibrateMathChallenge(material, state.calibration).contrast
  const index = material.rounds[state.rounds.length - 1]?.execution_item_index
  if (!recent?.choice || !contrast || index === undefined) return undefined
  return material.execution_pool[contrast[recent.choice]][index]
}

function recordAnswer(material: MathChallengeMaterial, state: State, answer: Answer, now: number) {
  if ((state.resumePhase ?? state.phase) === 'calibration') {
    const calibration = [...state.calibration, answer]
    return { ...enter(state, calibration.length === 12 ? 'calibrationComplete' : 'calibration', now), calibration }
  }
  const row = state.rounds[state.rounds.length - 1]
  if (!row?.choice || row.answer) return invalid()
  return { ...enter(state, 'executionFeedback', now), rounds: [...state.rounds.slice(0, -1), { ...row, answer }] }
}

function pushOffer(material: MathChallengeMaterial, state: State, choice: Round['choice'], outcome: Round['selectionOutcome'], now: number) {
  const plan = material.rounds[state.rounds.length]
  if (!plan) return invalid()
  const rounds = [...state.rounds, { round: plan.round, choice, selectionOutcome: outcome, answer: null }]
  return { ...enter(state, choice ? 'execute' : 'executionFeedback', now), rounds }
}

function apply(material: MathChallengeMaterial, state: State, action: z.infer<typeof command>, now: number): State {
  if (state.phase === 'finished') return invalid()
  if (action.kind === 'stop') {
    const active = state.resumePhase ?? state.phase
    let latest = state
    if (timed(state)) {
      const item = currentItem(material, state)
      if (!item) return invalid()
      latest = recordAnswer(material, state, { itemId: item.item_id,
        outcome: elapsed(state, now) >= material.maximum_item_ms ? 'TIMEOUT' : 'INTERRUPTED',
        optionKey: null, elapsedMs: Math.min(material.maximum_item_ms, elapsed(state, now)) }, now)
    } else if (active === 'offer') latest = pushOffer(material, state, null, 'INTERRUPTED', now)
    return finish(latest, 'STOPPED', now)
  }
  if (action.kind === 'pause' && state.phase !== 'paused')
    return { ...state, resumePhase: state.phase, phase: 'paused', lastAt: now, carriedMs: elapsed(state, now) }
  if (action.kind === 'resume' && state.phase === 'paused' && state.resumePhase)
    return { ...state, phase: state.resumePhase, resumePhase: null, phaseStartedAt: now, lastAt: now }
  if (state.phase === 'instructions' && action.kind === 'practice') return enter(state, 'practice', now)
  if (state.phase === 'practice' && (action.kind === 'answer' || action.kind === 'skip')) {
    if (material.practice[state.practiceIndex]?.item_id !== action.itemId) return invalid()
    return { ...enter(state, 'practiceFeedback', now), practiceIndex: state.practiceIndex + 1 }
  }
  if (state.phase === 'practiceFeedback' && action.kind === 'next')
    return enter(state, state.practiceIndex === material.practice.length ? 'practiceReview' : 'practice', now)
  if (state.phase === 'practiceReview') {
    if (action.kind === 'beginFormal') return enter(state, 'calibration', now)
    if (action.kind === 'repeatPractice' && state.practiceAttempt === 1)
      return { ...enter(state, 'practice', now), practiceAttempt: 2, practiceIndex: 0 }
    if (action.kind === 'cannotContinue' && state.practiceAttempt === 2) return finish(state, 'PRACTICE_NOT_UNDERSTOOD', now)
  }
  if (state.phase === 'calibrationComplete' && action.kind === 'next') {
    const { status } = calibrateMathChallenge(material, state.calibration)
    return status === 'CALIBRATED' ? enter(state, 'offer', now) : finish(state, status, now)
  }
  if (state.phase === 'offer') {
    const plan = material.rounds[state.rounds.length]
    if (action.kind === 'chooseOffer' && action.round === plan.round)
      return pushOffer(material, state, action.side === plan.higher_side ? 'higher' : 'lower', 'CHOSEN', now)
    if (action.kind === 'skipOffer') return pushOffer(material, state, null, 'SKIPPED', now)
    if (action.kind === 'considerOffer' && elapsed(state, now) >= 60_000) return enter(state, 'offer', now)
  }
  if (state.phase === 'executionFeedback' && action.kind === 'next')
    return state.rounds.length === material.rounds.length ? finish(state, 'COMPLETED', now) : enter(state, 'offer', now)
  if (!['calibration', 'execute'].includes(state.phase) || (action.kind !== 'skip' && action.kind !== 'answer')) return invalid()
  const item = currentItem(material, state)
  if (!item || item.item_id !== action.itemId) return invalid()
  return recordAnswer(material, state, {
    itemId: item.item_id, elapsedMs: elapsed(state, now),
    outcome: action.kind === 'answer' ? 'ANSWERED' : 'SKIPPED',
    optionKey: action.kind === 'answer' ? action.optionKey : null,
  }, now)
}

function project(material: MathChallengeMaterial, state: State, now: number) {
  if (state.phase === 'finished') return null
  if (state.phase === 'offer') {
    const plan = material.rounds[state.rounds.length]
    const contrast = calibrateMathChallenge(material, state.calibration).contrast
    if (!plan || !contrast) return invalid()
    const choices = (['left', 'right'] as const).map(side => {
      const key = side === plan.higher_side ? 'higher' : 'lower'
      return { side, label: plan.display_names[key], points: key === 'higher' ? plan.higher_reward : plan.lower_reward,
        tier: contrast[key], maxSeconds: material.maximum_item_ms / 1000 }
    })
    return { phase: 'mathChallengeOffer' as const, round: plan.round, count: material.rounds.length, choices,
      promptIdle: elapsed(state, now) >= 60_000, remainingMs: elapsed(state, now) < 60_000 ? 60_000 - elapsed(state, now) : null }
  }
  if (state.phase === 'practice' || state.phase === 'calibration' || state.phase === 'execute') {
    const item = currentItem(material, state)
    if (!item) return invalid()
    return {
      phase: 'mathChallengeItem' as const, step: state.phase, item: projectMathLearningItem(item),
      index: state.phase === 'practice' ? state.practiceIndex + 1 : state.phase === 'calibration' ? state.calibration.length + 1 : state.rounds.length,
      count: state.phase === 'practice' ? material.practice.length : state.phase === 'calibration' ? material.calibration.length : material.rounds.length,
      remainingMs: state.phase === 'practice' ? null : Math.max(0, material.maximum_item_ms - elapsed(state, now)),
    }
  }
  const result = state.phase === 'executionFeedback' ? state.rounds[state.rounds.length - 1] : undefined
  const item = result?.answer ? currentItem(material, state) : undefined
  const correct = result?.answer?.outcome === 'ANSWERED' ? item?.answer_key === result.answer.optionKey : null
  const offered = material.rounds[state.rounds.length - 1]
  return {
    phase: 'mathChallengeControl' as const, step: state.phase, canRetry: state.practiceAttempt === 1,
    ...(state.phase === 'practiceFeedback' ? { message: material.practice[state.practiceIndex - 1]?.rationale } : {}),
    ...(state.phase === 'calibrationComplete' ? { message: '前面的小练习完成了。' } : {}),
    ...(result ? { feedback: { correct, points: correct ? result.choice === 'higher' ? offered.higher_reward : offered.lower_reward : 0 } } : {}),
  }
}

export function advanceMathChallenge(material: MathChallengeMaterial, bindingHash: string,
  action: ControlledStepCommand, stored: Record<string, unknown> | undefined, now: number) {
  let state: State
  if (!stored) {
    if (action.type !== 'start') return invalid()
    state = { version: 1, bindingHash, phase: 'instructions', resumePhase: null, endReason: null,
      startsAt: now, lastAt: now, phaseStartedAt: now, carriedMs: 0, practiceAttempt: 1, practiceIndex: 0,
      calibration: [], rounds: [] }
  } else {
    state = mathChallengeStateSchema.parse(stored)
    if (state.bindingHash !== bindingHash || state.lastAt > now) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const submitted = action.type === 'commit' ? command.parse(action.command) : null
    if (state.phase !== 'paused' && timed(state) && elapsed(state, now) >= material.maximum_item_ms && submitted?.kind !== 'stop') {
      const item = currentItem(material, state)
      if (!item) return invalid()
      if (submitted && 'itemId' in submitted && submitted.itemId !== item.item_id) return invalid()
      state = recordAnswer(material, state, { itemId: item.item_id, elapsedMs: material.maximum_item_ms,
        outcome: 'TIMEOUT', optionKey: null }, now)
    } else if (submitted) state = apply(material, state, submitted, now)
    state = { ...state, lastAt: now }
  }
  return { state, view: project(material, state, now) }
}
