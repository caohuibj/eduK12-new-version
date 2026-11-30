import { z } from 'zod'
import { confidenceLevels, LearningProtocolError, projectLearningStimulus, type PrivateLearningMaterials } from './materials'
import type { RestudyPlan } from './protocol'
import type { LearningAnswer } from './scoring'
import feedbackPolicy from './m04-feedback.v1.json'

const confidence = z.union([z.literal(0), z.literal(25), z.literal(50), z.literal(75), z.literal(100)])
const optionId = z.enum(['A', 'B', 'C', 'D'])
const itemId = z.string().min(1).max(80)
const actions = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('next') }).strict(),
  z.object({ kind: z.literal('pretest'), option: optionId.nullable(), level: confidence.nullable() }).strict(),
  z.object({ kind: z.literal('posttest'), option: optionId.nullable() }).strict(),
  z.object({ kind: z.literal('reveal'), itemId }).strict(),
  z.object({ kind: z.literal('restudy'), items: z.array(itemId).max(6).optional() }).strict(),
  z.object({ kind: z.literal('focusLoss') }).strict(),
  z.object({ kind: z.literal('stop') }).strict(),
  z.object({ kind: z.literal('restartRequired') }).strict(),
])

type PretestResponse = LearningAnswer & { level: z.infer<typeof confidence> | null }
type Round = {
  pre: PretestResponse[]
  post: LearningAnswer[]
  restudied: string[]
  feedbackOpened: string[]
  interrupted: boolean
}
type Stop = 'COMPLETED' | 'EXITED' | 'PRACTICE_NOT_UNDERSTOOD' | 'RESTART_REQUIRED' | 'TIME_LIMIT'
const studyMs = 4000
const taskMs = 20 * 60 * 1000
const newRound = (): Round => ({ pre: [], post: [], restudied: [], feedbackOpened: [], interrupted: false })
const deny = (): never => { throw new LearningProtocolError('PROTOCOL_DEVIATION') }

export type RestudyStepState = {
  planHash: string
  revision: number
  startsAt: number
  lastAt: number
  shownAt: number | null
  phase: 'learn' | 'pretest' | 'feedback' | 'restudy' | 'posttest' | 'practiceReview' | 'finished'
  groupIndex: number
  position: number
  practiceRetry: boolean
  practice: Round
  rounds: (Round & { groupId: 'X' | 'Y' })[]
  endReason: Stop | null
}

export function initializeRestudySteps(plan: RestudyPlan, now: number): RestudyStepState {
  if (!Number.isSafeInteger(now)) return deny()
  return {
    planHash: plan.planHash, revision: 0, startsAt: now, lastAt: now, shownAt: null, phase: 'learn',
    groupIndex: -1, position: 0, practiceRetry: false, practice: newRound(), rounds: [], endReason: null,
  }
}

function assertStep(plan: RestudyPlan, state: RestudyStepState, revision: number, now: number) {
  if (state.planHash !== plan.planHash || state.revision !== revision || state.phase === 'finished'
    || !Number.isSafeInteger(now) || now < state.lastAt) deny()
}

function finish(state: RestudyStepState, endReason: Stop) {
  state.phase = 'finished'
  state.endReason = endReason
  state.shownAt = null
  return state
}

function findItem(materials: PrivateLearningMaterials, id: string) {
  const item = materials.M04.find(row => row.id === id)
  if (!item) throw new LearningProtocolError('REFERENCE_MISMATCH')
  return item
}

function currentRound(plan: RestudyPlan, state: RestudyStepState) {
  const practice = state.groupIndex === -1
  const group = plan.groups[state.groupIndex]
  const round = practice ? state.practice : state.rounds[state.groupIndex]
  const items = practice ? plan.practice : group.items
  return { practice, round, items, condition: group?.condition ?? 'selected' as const,
    assigned: group?.assignedRestudy ?? null, studyCount: practice ? 2 : 6 }
}

export function presentRestudyStep(
  materials: PrivateLearningMaterials, plan: RestudyPlan, prior: RestudyStepState, revision: number, now: number,
) {
  assertStep(plan, prior, revision, now)
  if (prior.shownAt !== null) throw new LearningProtocolError('RESTART_REQUIRED')
  const state = { ...prior, revision: prior.revision + 1, lastAt: now, shownAt: now }
  if (now - state.startsAt >= taskMs) return { state: finish(state, 'TIME_LIMIT'), view: null }
  const { practice, round, items, condition, studyCount } = currentRound(plan, state)
  const { phase, position } = state
  if (phase === 'feedback') {
    return { state, view: { phase: 'restudyFeedback' as const, practice, condition, studyCount,
      rows: items.map((id, i) => {
        const item = findItem(materials, id)
        const answer = round.pre[i]
        if (!answer || answer.itemId !== id) return deny()
        return { id, cue: item.stimulus.cue, status: answer.option === null || answer.interrupted
          ? 'missing' as const : answer.option === item.key ? 'correct' as const : 'incorrect' as const }
      }) } }
  }
  if (phase === 'practiceReview') return { state, view: { phase: 'practiceReview' as const, practice: true as const,
    completedPracticeItems: round.post.filter(row => row.option !== null).length } }
  const id = phase === 'restudy' ? round.restudied[position] : items[position]
  const item = findItem(materials, id)
  if (phase === 'learn' || phase === 'restudy') {
    return { state, view: { phase: 'study' as const, practice, stimulus: projectLearningStimulus(item, 'study') } }
  }
  const stimulus = { id: item.id, cue: item.stimulus.cue, options: item.options }
  if (phase === 'pretest') return { state, view: { phase: 'restudyPretest' as const, practice, stimulus, confidenceLevels } }
  if (phase === 'posttest') return { state, view: { phase: 'restudyPosttest' as const, practice, stimulus } }
  return deny()
}

function openGroup(state: RestudyStepState, plan: RestudyPlan, index: number) {
  state.groupIndex = index
  state.rounds.push({ groupId: plan.groups[index].groupId, ...newRound() })
  state.phase = 'learn'
}

export function commitRestudyStep(
  materials: PrivateLearningMaterials, plan: RestudyPlan, prior: RestudyStepState, revision: number,
  rawAction: unknown, now: number,
) {
  assertStep(plan, prior, revision, now)
  const action = actions.parse(rawAction)
  const state = structuredClone(prior)
  state.revision++
  state.lastAt = now
  if (action.kind === 'restartRequired' || action.kind === 'stop' || now - state.startsAt >= taskMs) {
    return { state: finish(state, action.kind === 'restartRequired' ? 'RESTART_REQUIRED'
      : action.kind === 'stop' ? 'EXITED' : 'TIME_LIMIT'), view: null }
  }
  if (prior.shownAt === null) return deny()
  const { practice, round, items, condition, assigned, studyCount } = currentRound(plan, state)
  if (action.kind === 'reveal') {
    if (state.phase !== 'feedback' || round.pre.length !== (practice ? plan.practice.length : feedbackPolicy.presentedPretestCount)
      || !feedbackPolicy.conditions.includes(condition)) return deny()
    const response = round.pre.find(row => row.itemId === action.itemId)
    if (!response || !items.includes(action.itemId)) return deny()
    const item = findItem(materials, action.itemId)
    if (!round.feedbackOpened.includes(item.id)) round.feedbackOpened.push(item.id)
    return { state, view: { phase: 'restudyAnswerDetail' as const, itemId: item.id, cue: item.stimulus.cue,
      selectedText: item.options.find(option => option.id === response.option)?.value ?? null,
      correctText: item.options.find(option => option.id === item.key)!.value } }
  }
  state.shownAt = null
  const lostFocus = action.kind === 'focusLoss'
  if ((state.phase === 'learn' || state.phase === 'restudy')
    && (lostFocus || (action.kind === 'next' && now - prior.shownAt >= studyMs))) {
    if (lostFocus) round.interrupted = true
    if (++state.position === (state.phase === 'learn' ? items.length : studyCount)) {
      state.position = 0
      state.phase = state.phase === 'learn' ? 'pretest' : 'posttest'
    }
  } else if (state.phase === 'pretest' && (action.kind === 'pretest' || lostFocus)) {
    round.pre.push({ itemId: items[state.position++], option: action.kind === 'pretest' ? action.option : null,
      level: action.kind === 'pretest' ? action.level : null,
      ...(lostFocus ? { interrupted: true, reason: 'FOCUS_LOSS' } : action.option === null ? { reason: 'SKIPPED' } : {}) })
    if (state.position === items.length) {
      state.position = 0
      state.phase = 'feedback'
    }
  } else if (state.phase === 'feedback' && action.kind === 'restudy') {
    const selection = assigned ?? action.items
    if (!selection || selection.length !== studyCount || new Set(selection).size !== studyCount
      || selection.some(id => !items.includes(id)) || (assigned && action.items !== undefined)) return deny()
    round.restudied = [...selection]
    state.phase = 'restudy'
  } else if (state.phase === 'posttest' && (action.kind === 'posttest' || lostFocus)) {
    round.post.push({ itemId: items[state.position++], option: action.kind === 'posttest' ? action.option : null,
      ...(lostFocus ? { interrupted: true, reason: 'FOCUS_LOSS' } : action.option === null ? { reason: 'SKIPPED' } : {}) })
    if (state.position === items.length) {
      state.position = 0
      if (practice) state.phase = 'practiceReview'
      else if (state.groupIndex + 1 < plan.groups.length) openGroup(state, plan, state.groupIndex + 1)
      else finish(state, 'COMPLETED')
    }
  } else if (state.phase === 'practiceReview' && action.kind === 'next') {
    const completedPractice = !round.interrupted && round.pre.every(row => row.option !== null) && round.post.every(row => row.option !== null)
    if (completedPractice) openGroup(state, plan, 0)
    else if (state.practiceRetry) finish(state, 'PRACTICE_NOT_UNDERSTOOD')
    else {
      state.practiceRetry = true
      state.practice = newRound()
      state.phase = 'learn'
    }
  } else return deny()
  return { state, view: null }
}
