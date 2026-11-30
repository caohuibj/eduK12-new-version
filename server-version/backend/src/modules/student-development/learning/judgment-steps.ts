import { z } from 'zod'
import { LearningProtocolError, projectLearningStimulus, type PrivateLearningMaterials } from './materials'
import type { JudgmentPlan } from './protocol'
import type { LearningAnswer } from './scoring'

const cardinal = z.union([z.literal(0), z.literal(25), z.literal(50), z.literal(75), z.literal(100)])
const commands = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('next') }).strict(),
  z.object({ kind: z.literal('confirmProbability'), zero: z.enum(['will', 'willNot']), hundred: z.enum(['will', 'willNot']) }).strict(),
  z.object({ kind: z.literal('judge'), level: cardinal.nullable() }).strict(),
  z.object({ kind: z.literal('recognize'), option: z.enum(['A', 'B', 'C', 'D']).nullable() }).strict(),
  z.object({ kind: z.literal('focusLoss') }).strict(),
  z.object({ kind: z.literal('stop') }).strict(),
  z.object({ kind: z.literal('restartRequired') }).strict(),
])
type Judgment = { itemId: string; level: z.infer<typeof cardinal> | null }
type Phase = 'study' | 'rest' | 'judgment' | 'recognition' | 'practiceReview' | 'finished'
type QualityStop = 'COMPLETED' | 'EXITED' | 'PRACTICE_NOT_UNDERSTOOD' | 'RESTART_REQUIRED' | 'TIME_LIMIT'
const times = { study: 4000, rest: 10000, recognition: 20000, task: 1200000 }

export type JudgmentStepState = {
  planHash: string
  revision: number
  startsAt: number
  lastAt: number
  shownAt: number | null
  phase: Phase
  practice: boolean
  practiceRetry: boolean
  probabilityUnderstood: boolean
  studyInterrupted: boolean
  practiceInterrupted: boolean
  practiceCompletions: number
  practicedJudgment: boolean
  group: number
  position: number
  judgments: Judgment[]
  recognition: LearningAnswer[]
  endReason: QualityStop | null
}

export function initializeJudgmentSteps(plan: JudgmentPlan, now: number): JudgmentStepState {
  if (!Number.isSafeInteger(now)) throw new LearningProtocolError('PROTOCOL_DEVIATION')
  return {
    planHash: plan.planHash, revision: 0, startsAt: now, lastAt: now, shownAt: null, phase: 'study',
    practice: true, practiceRetry: false, probabilityUnderstood: false, studyInterrupted: false,
    practiceInterrupted: false, practiceCompletions: 0, practicedJudgment: false, group: 0, position: 0,
    judgments: [], recognition: [], endReason: null,
  }
}

function assertStep(plan: JudgmentPlan, state: JudgmentStepState, expectedRevision: number, now: number) {
  if (state.planHash !== plan.planHash || state.revision !== expectedRevision || state.phase === 'finished'
    || !Number.isSafeInteger(now) || now < state.lastAt)
    throw new LearningProtocolError('PROTOCOL_DEVIATION')
}

function stop(state: JudgmentStepState, endReason: QualityStop) {
  state.phase = 'finished'
  state.endReason = endReason
  return state
}

function practiceItems(plan: JudgmentPlan, state: JudgmentStepState) {
  return plan.practice.slice(state.group * 2, state.group * 2 + 2)
}

function stimulusId(plan: JudgmentPlan, state: JudgmentStepState) {
  if (state.practice) return practiceItems(plan, state)[state.position]
  if (state.phase === 'recognition') return plan.testOrder[state.position]
  return plan.groups[state.group]?.[state.position]
}

export function presentJudgmentStep(
  materials: PrivateLearningMaterials, plan: JudgmentPlan, prior: JudgmentStepState,
  expectedRevision: number, now: number,
) {
  assertStep(plan, prior, expectedRevision, now)
  if (prior.shownAt !== null) throw new LearningProtocolError('RESTART_REQUIRED')
  const state = { ...prior, revision: prior.revision + 1, lastAt: now, shownAt: now }
  if (now - state.startsAt >= times.task) return { state: stop(state, 'TIME_LIMIT'), view: { phase: 'finished' as const } }
  const { phase, practice } = state
  if (phase === 'rest') return { state, view: { phase, practice, durationMs: times.rest } }
  if (phase === 'practiceReview')
    return { state, view: { phase, practice, completedPracticeItems: state.practiceCompletions, checkProbability: true } }
  if (phase !== 'study' && phase !== 'judgment' && phase !== 'recognition')
    throw new LearningProtocolError('PROTOCOL_DEVIATION')
  const item = materials.M03.find(row => row.id === stimulusId(plan, state))
  if (!item) throw new LearningProtocolError('REFERENCE_MISMATCH')
  return { state, view: { phase, practice, stimulus: projectLearningStimulus(item, phase) } }
}

function advanceStudy(plan: JudgmentPlan, state: JudgmentStepState) {
  const groupSize = state.practice ? practiceItems(plan, state).length : plan.groups[state.group].length
  if (++state.position === groupSize) {
    state.position = 0
    state.phase = state.practice ? 'judgment' : 'rest'
  }
}

function advanceJudgment(plan: JudgmentPlan, state: JudgmentStepState) {
  const size = state.practice ? practiceItems(plan, state).length : plan.groups[state.group].length
  if (++state.position !== size) return
  state.position = 0
  if (state.practice || state.group + 1 === plan.groups.length) state.phase = 'recognition'
  else {
    state.group++
    state.phase = 'study'
  }
}

function advanceRecognition(plan: JudgmentPlan, state: JudgmentStepState) {
  if (++state.position !== (state.practice ? 2 : plan.testOrder.length)) return
  state.position = 0
  if (!state.practice) stop(state, 'COMPLETED')
  else if (++state.group === 2) state.phase = 'practiceReview'
  else {
    state.phase = 'study'
    state.practiceInterrupted = false
  }
}

export function commitJudgmentStep(
  materials: PrivateLearningMaterials, plan: JudgmentPlan, prior: JudgmentStepState, expectedRevision: number,
  rawAction: unknown, now: number, facilitatorConfirmedProbability = false,
): JudgmentStepState {
  assertStep(plan, prior, expectedRevision, now)
  const action = commands.parse(rawAction)
  const state = structuredClone(prior)
  state.revision++
  state.lastAt = now
  state.shownAt = null
  if (action.kind === 'restartRequired') return stop(state, 'RESTART_REQUIRED')
  if (action.kind === 'stop') return stop(state, 'EXITED')
  if (now - state.startsAt >= times.task) return stop(state, 'TIME_LIMIT')
  if (prior.shownAt === null) throw new LearningProtocolError('PROTOCOL_DEVIATION')
  const elapsed = now - prior.shownAt
  if (state.phase === 'study' && (action.kind === 'focusLoss' || (action.kind === 'next' && elapsed >= times.study))) {
    if (action.kind === 'focusLoss') {
      if (state.practice) state.practiceInterrupted = true
      else state.studyInterrupted = true
    }
    advanceStudy(plan, state)
  } else if (state.phase === 'rest' && action.kind === 'next' && elapsed >= times.rest) {
    state.phase = 'judgment'
  } else if (state.phase === 'judgment' && (action.kind === 'judge' || action.kind === 'focusLoss')) {
    const level = action.kind === 'judge' ? action.level : null
    const itemId = stimulusId(plan, state)
    if (state.practice) state.practicedJudgment = level !== null
    else state.judgments.push({ itemId, level })
    advanceJudgment(plan, state)
  } else if (state.phase === 'recognition' && (action.kind === 'recognize' || action.kind === 'focusLoss')) {
    const itemId = stimulusId(plan, state)
    const item = materials.M03.find(row => row.id === itemId)
    if (!item) throw new LearningProtocolError('REFERENCE_MISMATCH')
    const option = action.kind === 'recognize' && elapsed < times.recognition ? action.option : null
    if (option !== null && !item.options.some(row => row.id === option)) throw new LearningProtocolError('PROTOCOL_DEVIATION')
    if (state.practice) {
      if (option !== null && state.practicedJudgment && !state.practiceInterrupted) state.practiceCompletions++
    } else {
      const reason = action.kind === 'focusLoss' ? 'FOCUS_LOSS'
        : elapsed >= times.recognition ? 'OMISSION_TIMEOUT' : option === null ? 'SKIPPED' : undefined
      state.recognition.push({ itemId, option, ...(reason ? { reason } : {}),
        ...(reason === 'FOCUS_LOSS' ? { interrupted: true } : {}) })
    }
    advanceRecognition(plan, state)
  } else if (state.phase === 'practiceReview' && (action.kind === 'next' || action.kind === 'confirmProbability')) {
    const confirmed = action.kind === 'confirmProbability'
      ? action.zero === 'willNot' && action.hundred === 'will' : facilitatorConfirmedProbability
    if (state.practiceCompletions >= 3 && confirmed) {
      state.practice = false
      state.probabilityUnderstood = true
    } else if (!state.practiceRetry) {
      state.practiceRetry = true
      state.practiceCompletions = 0
    } else {
      return stop(state, 'PRACTICE_NOT_UNDERSTOOD')
    }
    state.group = 0
    state.position = 0
    state.phase = 'study'
    state.practiceInterrupted = false
  } else {
    throw new LearningProtocolError('PROTOCOL_DEVIATION')
  }
  return state
}
