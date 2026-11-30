import { z } from 'zod'
import { LearningProtocolError, projectLearningStimulus, type PrivateLearningMaterials } from './materials'
import type { ArithmeticPlan } from './protocol'
import { scoreChallengeChoice, scoreReengagement, type LearningAnswer } from './scoring'

const reasons = ['OMISSION_TIMEOUT', 'SKIPPED', 'FOCUS_LOSS'] as const
const answer = z.object({
  kind: z.literal('answer'),
  option: z.enum(['A', 'B', 'C', 'D']).nullable(),
  reason: z.enum(reasons).optional(),
}).strict()
const command = z.discriminatedUnion('kind', [
  answer,
  z.object({ kind: z.literal('next') }).strict(),
  z.object({ kind: z.literal('chooseDifficulty'), choice: z.enum(['easy', 'hard']).nullable() }).strict(),
  z.object({ kind: z.literal('chooseResponse'), choice: z.enum(['retry', 'hint', 'switch', 'end']) }).strict(),
  z.object({ kind: z.literal('stop') }).strict(),
  z.object({ kind: z.literal('restartRequired') }).strict(),
])

type Action = z.infer<typeof command>
type Phase = 'demo' | 'practice' | 'practiceReview' | 'calibration' | 'chooseDifficulty'
  | 'execute' | 'executionReview' | 'initial' | 'afterInitial' | 'followup' | 'finished'
type EndReason = 'COMPLETED' | 'EXITED' | 'PRACTICE_NOT_UNDERSTOOD'
  | 'NO_CALIBRATED_CONTRAST' | 'NO_CHALLENGE_CONTRAST' | 'RESTART_REQUIRED' | 'TIME_LIMIT'
type Difficulty = 1 | 2 | 3
type Reengagement = Extract<Action, { kind: 'chooseResponse' }>['choice']
type Outcome = 'correct' | 'incorrect' | 'missing'

const applicationLimitMs = 20 * 60 * 1000
const questionLimitMs = 20_000
const hints: Record<Difficulty, string> = {
  1: '先将两数相加',
  2: '先乘后加',
  3: '先算括号，再乘，最后减',
}

export type ArithmeticStepState = {
  planHash: string
  revision: number
  // Integer milliseconds from the server clock in the persistence adapter.
  startsAt: number
  lastAt: number
  shownAt: number | null
  phase: Phase
  demoIndex: number
  practiceRound: number
  practice: LearningAnswer[][]
  calibration: LearningAnswer[]
  comparisonDifficulty: Difficulty | null
  choices: { choice: 'easy' | 'hard' | null; responses: LearningAnswer[] }[]
  attempts: { initial: LearningAnswer; choice: Reengagement | null; followup: LearningAnswer | null }[]
  endReason: EndReason | null
}

export function initializeArithmeticSteps(plan: ArithmeticPlan, now: number): ArithmeticStepState {
  if (!Number.isSafeInteger(now)) throw new LearningProtocolError('PROTOCOL_DEVIATION')
  return {
    planHash: plan.planHash, revision: 0, startsAt: now, lastAt: now, shownAt: null, phase: 'demo', demoIndex: 0,
    practiceRound: 0, practice: [[]], calibration: [], comparisonDifficulty: null, choices: [], attempts: [], endReason: null,
  }
}

function assertStep(plan: ArithmeticPlan, state: ArithmeticStepState, expectedRevision: number, now: number) {
  if (state.planHash !== plan.planHash || state.revision !== expectedRevision
    || state.phase === 'finished' || !Number.isSafeInteger(now) || now < state.lastAt) {
    throw new LearningProtocolError('PROTOCOL_DEVIATION')
  }
}

function end(state: ArithmeticStepState, reason: EndReason) {
  state.phase = 'finished'
  state.endReason = reason
}

function formalItem(plan: ArithmeticPlan, difficulty: Difficulty | null, index: number): string {
  const id = plan.plans.find(row => row.difficulty === difficulty)?.formal[index]
  if (!id) throw new LearningProtocolError('PROTOCOL_DEVIATION')
  return id
}

function stimulusId(plan: ArithmeticPlan, state: ArithmeticStepState): string | null {
  const practice = state.practice[state.practiceRound]
  const lastChoice = state.choices.at(-1)
  const lastAttempt = state.attempts.at(-1)
  const previouslyExposed = state.attempts.length + state.attempts.filter(x => x.choice === 'switch' && x.followup).length
  switch (state.phase) {
    case 'demo': return plan.plans[state.demoIndex].demo
    case 'practice': return plan.practice[practice.length]
    case 'calibration': return plan.calibration[state.calibration.length]
    case 'execute': {
      const choice = lastChoice!.choice!
      const position = state.choices.filter(row => row.choice === choice).reduce((n, row) => n + row.responses.length, 0)
      return formalItem(plan, choice === 'easy' ? 1 : state.comparisonDifficulty, position)
    }
    case 'initial': return formalItem(plan, state.comparisonDifficulty, previouslyExposed)
    case 'followup': return lastAttempt!.choice === 'switch'
      ? formalItem(plan, state.comparisonDifficulty, previouslyExposed) : lastAttempt!.initial.itemId
    default: return null
  }
}

function outcome(materials: PrivateLearningMaterials, plan: ArithmeticPlan, row: LearningAnswer): Outcome {
  if (row.option === null || row.interrupted) return 'missing'
  return materials[plan.task].find(item => item.id === row.itemId)!.key === row.option ? 'correct' : 'incorrect'
}

export function presentArithmeticStep(
  materials: PrivateLearningMaterials, plan: ArithmeticPlan, prior: ArithmeticStepState,
  expectedRevision: number, now: number,
) {
  assertStep(plan, prior, expectedRevision, now)
  if (prior.shownAt !== null) throw new LearningProtocolError('RESTART_REQUIRED')
  const state = { ...prior, revision: prior.revision + 1, lastAt: now, shownAt: now }
  if (now - state.startsAt >= applicationLimitMs) {
    end(state, 'TIME_LIMIT')
    return { state, view: { phase: 'finished' as const, reason: state.endReason } }
  }
  const id = stimulusId(plan, state)
  if (id) {
    const item = materials[plan.task].find(row => row.id === id)
    if (!item) throw new LearningProtocolError('REFERENCE_MISMATCH')
    const stimulus = projectLearningStimulus(item, 'arithmetic')
    const hint = state.phase === 'followup' && state.attempts.at(-1)?.choice === 'hint' ? hints[item.difficulty] : null
    return { state, view: {
      phase: state.phase, stimulus, hint,
      timeoutMs: ['calibration', 'execute', 'initial', 'followup'].includes(state.phase) ? questionLimitMs : null,
      ...(state.phase === 'demo' ? { demonstrationOption: item.key } : {}),
    } }
  }
  if (state.phase === 'chooseDifficulty') {
    const { hardSide, rewardRatio } = plan.offers[state.choices.length]
    const easy = { choice: 'easy', difficulty: 1, points: 1 }
    const hard = { choice: 'hard', difficulty: state.comparisonDifficulty, points: rewardRatio }
    return { state, view: { phase: state.phase, offers: hardSide === 'left' ? [hard, easy] : [easy, hard] } }
  }
  if (state.phase === 'afterInitial') {
    const observed = outcome(materials, plan, state.attempts.at(-1)!.initial)
    const feedback = observed === 'correct' ? '本题完成，答对了'
      : observed === 'incorrect' ? '这次答案没有匹配。你可以选下一步。' : null
    const choices = observed === 'incorrect' ? ['retry', 'hint', 'switch', 'end'] : ['next', 'end']
    return { state, view: { phase: state.phase, feedback, choices } }
  }
  if (state.phase === 'executionReview') {
    const last = state.choices.at(-1)!
    const observed = outcome(materials, plan, last.responses.at(-1)!)
    const points = observed === 'missing' ? null : observed === 'incorrect' ? 0
      : last.choice === 'hard' ? plan.offers[state.choices.length - 1].rewardRatio : 1
    return { state, view: { phase: state.phase, outcome: observed, points } }
  }
  if (state.phase === 'practiceReview') {
    const row = state.practice[state.practiceRound].at(-1)!
    return { state, view: { phase: state.phase, outcome: outcome(materials, plan, row) } }
  }
  throw new LearningProtocolError('PROTOCOL_DEVIATION')
}

function recordAnswer(
  materials: PrivateLearningMaterials, plan: ArithmeticPlan, state: ArithmeticStepState,
  action: Extract<Action, { kind: 'answer' }>, now: number,
): LearningAnswer {
  const id = stimulusId(plan, state)
  const item = materials[plan.task].find(row => row.id === id)
  if (!item || (action.option !== null && !item.options.some(option => option.id === action.option))
    || (action.reason !== undefined && action.reason !== 'FOCUS_LOSS' && action.option !== null)
    || (action.reason === undefined && action.option === null)) {
    throw new LearningProtocolError('PROTOCOL_DEVIATION')
  }
  const expired = state.phase !== 'practice' && now - state.shownAt! >= questionLimitMs
  if (action.reason === 'OMISSION_TIMEOUT' && !expired) throw new LearningProtocolError('PROTOCOL_DEVIATION')
  const reason = expired ? 'OMISSION_TIMEOUT' : action.reason
  return { itemId: item.id, option: expired ? null : action.option, ...(reason ? { reason } : {}),
    ...(reason === 'FOCUS_LOSS' ? { interrupted: true } : {}) }
}

function finishPractice(materials: PrivateLearningMaterials, plan: ArithmeticPlan, state: ArithmeticStepState) {
  const rows = state.practice[state.practiceRound]
  const correct = rows.filter(row => outcome(materials, plan, row) === 'correct')
  const passed = correct.length >= 5 && plan.plans.every(level =>
    correct.some(row => level.practice.includes(row.itemId)))
  if (passed) {
    state.phase = 'calibration'
  } else if (state.practiceRound === 0) {
    state.practiceRound++
    state.practice.push([])
    state.phase = 'practice'
  } else {
    end(state, 'PRACTICE_NOT_UNDERSTOOD')
  }
}

function finishCalibration(materials: PrivateLearningMaterials, plan: ArithmeticPlan, state: ArithmeticStepState) {
  const input = { calibration: state.calibration, blocks: [] }
  const result = plan.task === 'M01' ? scoreChallengeChoice(materials, plan, input) : scoreReengagement(materials, plan, input)
  state.comparisonDifficulty = result.comparisonDifficulty
  if (result.applicability === 'OK') state.phase = plan.task === 'M01' ? 'chooseDifficulty' : 'initial'
  else end(state, result.applicability)
}

function nextBlock(state: ArithmeticStepState, phase: 'initial' | 'chooseDifficulty') {
  if ((phase === 'initial' ? state.attempts.length : state.choices.length) === 12) end(state, 'COMPLETED')
  else state.phase = phase
}

export function commitArithmeticStep(
  materials: PrivateLearningMaterials, plan: ArithmeticPlan, prior: ArithmeticStepState,
  expectedRevision: number, rawAction: unknown, now: number,
): ArithmeticStepState {
  assertStep(plan, prior, expectedRevision, now)
  const action = command.parse(rawAction)
  const state = structuredClone(prior)
  state.revision++
  state.lastAt = now
  if (action.kind === 'restartRequired' || action.kind === 'stop' || now - state.startsAt >= applicationLimitMs) {
    end(state, action.kind === 'restartRequired' ? 'RESTART_REQUIRED' : action.kind === 'stop' ? 'EXITED' : 'TIME_LIMIT')
    return state
  }
  if (prior.shownAt === null) throw new LearningProtocolError('PROTOCOL_DEVIATION')
  const lastChoice = state.choices.at(-1)
  const lastAttempt = state.attempts.at(-1)
  if (action.kind === 'next' && state.phase === 'demo') {
    if (++state.demoIndex === plan.plans.length) state.phase = 'practice'
  } else if (action.kind === 'next' && state.phase === 'practiceReview') {
    if (state.practice[state.practiceRound].length === plan.practice.length) finishPractice(materials, plan, state)
    else state.phase = 'practice'
  } else if (action.kind === 'next' && state.phase === 'executionReview') {
    if (lastChoice!.responses.length === 2) nextBlock(state, 'chooseDifficulty')
    else state.phase = 'execute'
  } else if (action.kind === 'next' && state.phase === 'afterInitial' && outcome(materials, plan, lastAttempt!.initial) !== 'incorrect') {
    nextBlock(state, 'initial')
  } else if (action.kind === 'chooseDifficulty' && state.phase === 'chooseDifficulty') {
    state.choices.push({ choice: action.choice, responses: [] })
    if (action.choice === null) nextBlock(state, 'chooseDifficulty')
    else state.phase = 'execute'
  } else if (action.kind === 'chooseResponse' && state.phase === 'afterInitial'
    && outcome(materials, plan, lastAttempt!.initial) === 'incorrect') {
    lastAttempt!.choice = action.choice
    if (action.choice === 'end') end(state, 'EXITED')
    else state.phase = 'followup'
  } else if (action.kind === 'answer' && ['practice', 'calibration', 'execute', 'initial', 'followup'].includes(state.phase)) {
    const row = recordAnswer(materials, plan, prior, action, now)
    if (state.phase === 'practice') {
      state.practice[state.practiceRound].push(row)
      state.phase = 'practiceReview'
    } else if (state.phase === 'calibration') {
      state.calibration.push(row)
      if (state.calibration.length === plan.calibration.length) finishCalibration(materials, plan, state)
    } else if (state.phase === 'execute') {
      lastChoice!.responses.push(row)
      state.phase = 'executionReview'
    } else if (state.phase === 'initial') {
      state.attempts.push({ initial: row, choice: null, followup: null })
      state.phase = 'afterInitial'
    } else {
      lastAttempt!.followup = row
      nextBlock(state, 'initial')
    }
  } else {
    throw new LearningProtocolError('PROTOCOL_DEVIATION')
  }
  state.shownAt = null
  return state
}
