import { rankArea } from '../../cognitive/block-activities/protocol'
import { confidenceLevels, LearningProtocolError, type LearningItem, type OptionId, type PrivateLearningMaterials } from './materials'
import type { ArithmeticPlan, JudgmentPlan, RestudyPlan } from './protocol'

export type LearningAnswer = { itemId: string; option: OptionId | null; interrupted?: boolean; reason?: 'OMISSION_TIMEOUT' | 'SKIPPED' | 'FOCUS_LOSS' }
type Counts = { correct: number; valid: number }
type Difficulty = 1 | 2 | 3
const difficulties: Difficulty[] = [1, 2, 3]
const rate = ({ correct, valid }: Counts, minimum: number) => valid >= minimum ? correct / valid : null
const counts = (): Counts => ({ correct: 0, valid: 0 })
const fail = (): never => { throw new LearningProtocolError('PROTOCOL_DEVIATION') }

function keyed(materials: PrivateLearningMaterials, plan: ArithmeticPlan | JudgmentPlan | RestudyPlan) {
  return new Map<string, LearningItem>(materials[plan.task].map(item => [item.id, item]))
}

function observed(byId: ReadonlyMap<string, LearningItem>, expected: string | undefined, answer: LearningAnswer): boolean | null {
  if (!expected || answer.itemId !== expected) return fail()
  const item = byId.get(expected)
  if (!item || (answer.option !== null && !item.options.some(option => option.id === answer.option))) return fail()
  return answer.interrupted || answer.option === null ? null : item.key === answer.option
}

function add(target: Counts, validOutcome: boolean | null) {
  if (validOutcome === null) return
  target.valid++
  target.correct += Number(validOutcome)
}

function calibrated(plan: ArithmeticPlan, responses: readonly LearningAnswer[], byId: Map<string, LearningItem>) {
  const statistics = { 1: counts(), 2: counts(), 3: counts() }
  responses.forEach((answer, index) => {
    const outcome = observed(byId, plan.calibration[index], answer)
    const item = byId.get(answer.itemId)
    if (!item || !('difficulty' in item)) return fail()
    add(statistics[item.difficulty], outcome)
  })
  return difficulties.map(difficulty => ({ difficulty, ...statistics[difficulty], rate: rate(statistics[difficulty], 6) }))
}

function closest(candidates: readonly (Counts & { difficulty: Difficulty })[], targetPercent: number) {
  const distance = (item: Counts) => Math.abs(100 * item.correct - targetPercent * item.valid)
  const ordered = [...candidates].sort((a, b) =>
    distance(a) * b.valid - distance(b) * a.valid || a.difficulty - b.difficulty)
  return ordered[0]?.difficulty ?? null
}

type OfferBlock = { choice: 'easy' | 'hard' | null; responses: readonly LearningAnswer[] }
export function scoreChallengeChoice(materials: PrivateLearningMaterials, plan: ArithmeticPlan, input: {
  calibration: readonly LearningAnswer[]; blocks: readonly OfferBlock[]
}) {
  if (plan.task !== 'M01' || input.blocks.length > plan.offers.length) return fail()
  const bank = keyed(materials, plan)
  const calibration = calibrated(plan, input.calibration, bank)
  const low = calibration[0]
  const hard = low.rate !== null && low.rate >= 0.75 && calibration.every(item => item.valid >= 6)
    ? closest(calibration.slice(1).filter(item => item.rate !== null && item.rate >= 0.35 && item.rate <= 0.85
      && low.correct * item.valid * 10 - item.correct * low.valid * 10 >= low.valid * item.valid), 65) : null
  if (hard === null && input.blocks.length) return fail()
  if (input.blocks.length && input.calibration.length !== plan.calibration.length) return fail()
  const offers = { 1: counts(), 2: counts(), 3: counts() }
  const executions = { easy: counts(), hard: counts() }
  const next = { easy: 0, hard: 0 }
  input.blocks.forEach((block, index) => {
    if (block.responses.length > 2 || (!block.choice && block.responses.length)) return fail()
    if (!block.choice) return
    const canContinue = index === input.blocks.length - 1 || block.responses.length === 2
    if (!canContinue) return fail()
    const offer = plan.offers[index]
    add(offers[offer.rewardRatio], block.choice === 'hard')
    const difficulty = block.choice === 'easy' ? 1 : hard!
    const keys = plan.plans.find(row => row.difficulty === difficulty)!.formal
    block.responses.forEach(response => {
      add(executions[block.choice!], observed(bank, keys[next[block.choice!]++], response))
    })
  })
  const overall = Object.values(offers).reduce(({ correct, valid }, row) =>
    ({ correct: correct + row.correct, valid: valid + row.valid }), counts())
  return {
    calibration, comparisonDifficulty: hard,
    applicability: hard === null ? 'NO_CALIBRATED_CONTRAST' as const : 'OK' as const,
    validChoices: overall.valid, hardChoices: overall.correct, hardChoiceRate: rate(overall, 10),
    byReward: Object.entries(offers).map(([rewardRatio, observedChoices]) => ({
      rewardRatio: Number(rewardRatio), validChoices: observedChoices.valid, hardChoices: observedChoices.correct,
      hardChoiceRate: rate(observedChoices, 3),
    })),
    easyExecution: { ...executions.easy, rate: rate(executions.easy, 6) },
    hardExecution: { ...executions.hard, rate: rate(executions.hard, 6) },
  }
}

type Reengagement = 'retry' | 'hint' | 'switch' | 'end'
type ErrorBlock = { initial: LearningAnswer; choice: Reengagement | null; followup: LearningAnswer | null }
export function scoreReengagement(materials: PrivateLearningMaterials, plan: ArithmeticPlan, input: {
  calibration: readonly LearningAnswer[]; blocks: readonly ErrorBlock[]
}) {
  if (plan.task !== 'M02' || input.blocks.length > 12) return fail()
  const bank = keyed(materials, plan)
  const calibration = calibrated(plan, input.calibration, bank)
  const difficulty = calibration.every(item => item.valid >= 6)
    ? closest(calibration.filter(item => item.rate !== null && item.rate >= 0.25 && item.rate <= 0.85), 55) : null
  if (input.blocks.length && (difficulty === null || input.calibration.length !== plan.calibration.length)) return fail()
  const keys = plan.plans.find(row => row.difficulty === difficulty)?.formal ?? []
  const initial = counts()
  const distribution = { retry: 0, hint: 0, switch: 0, end: 0, noChoice: 0 }
  const followups = { retry: counts(), hint: counts(), switch: counts() }
  let cursor = 0
  input.blocks.forEach((block, index) => {
    const stimulus = keys[cursor++]
    const result = observed(bank, stimulus, block.initial)
    add(initial, result)
    if (result !== false) {
      if (block.choice || block.followup) return fail()
      return
    }
    if (!block.choice) {
      if (block.followup || index !== input.blocks.length - 1) return fail()
      distribution.noChoice++
      return
    }
    distribution[block.choice]++
    if (block.choice === 'end') {
      if (block.followup || index !== input.blocks.length - 1) return fail()
      return
    }
    if (block.followup) {
      const expected = block.choice === 'switch' ? keys[cursor++] : stimulus
      add(followups[block.choice], observed(bank, expected, block.followup))
    } else if (index !== input.blocks.length - 1) return fail()
  })
  const errors = initial.valid - initial.correct
  const reengaged = distribution.retry + distribution.hint + distribution.switch
  const choices = reengaged + distribution.end
  return {
    calibration, comparisonDifficulty: difficulty,
    applicability: difficulty === null ? 'NO_CHALLENGE_CONTRAST' as const : 'OK' as const,
    initial: { ...initial, rate: rate(initial, 1) }, errors, distribution, validErrorChoices: choices,
    reengageRate: errors >= 4 && choices >= 4 ? reengaged / choices : null,
    retrySuccess: rate(followups.retry, 3), hintSuccess: rate(followups.hint, 3), switchSuccess: rate(followups.switch, 3),
  }
}

type Confidence = typeof confidenceLevels[number]
export function scoreLearningJudgment(materials: PrivateLearningMaterials, plan: JudgmentPlan, input: {
  probabilityUnderstood: boolean
  studyInterrupted: boolean
  judgments: readonly { itemId: string; level: Confidence | null }[]
  recognition: readonly LearningAnswer[]
}) {
  const bank = keyed(materials, plan)
  const studyOrder = plan.groups.flat()
  const confidence = new Map<string, number>()
  input.judgments.forEach((answer, index) => {
    if (answer.itemId !== studyOrder[index]) return fail()
    if (answer.level === null) return
    if (!confidenceLevels.includes(answer.level)) return fail()
    confidence.set(answer.itemId, answer.level / 100)
  })
  if (input.recognition.length && input.judgments.length !== studyOrder.length) return fail()
  const recognition = counts()
  const allowPaired = input.probabilityUnderstood && !input.studyInterrupted
  const paired = input.recognition.flatMap((answer, index) => {
    const correct = observed(bank, plan.testOrder[index], answer)
    add(recognition, correct)
    const p = confidence.get(answer.itemId)
    return allowPaired && correct !== null && p !== undefined ? [{ p, correct }] : []
  })
  const unit = paired.length
  const bias = unit >= 20 ? 100 * paired.reduce((sum, item) => sum + item.p - Number(item.correct), 0) / unit : null
  const brier = unit >= 20 ? paired.reduce((sum, item) => sum + (item.p - Number(item.correct)) ** 2, 0) / unit : null
  const positives = paired.filter(item => item.correct).map(item => item.p)
  const negatives = paired.filter(item => !item.correct).map(item => item.p)
  return {
    recognition: { ...recognition, rate: rate(recognition, 20) },
    pairs: unit, calibrationBiasPP: bias, brier,
    auc: unit >= 20 && positives.length >= 5 && negatives.length >= 5 ? rankArea(positives, negatives) : null,
    confidenceGroups: confidenceLevels.map(level => {
      const same = paired.filter(item => item.p * 100 === level)
      const correct = same.filter(item => item.correct).length
      return { level, valid: same.length, correct, rate: rate({ correct, valid: same.length }, 3) }
    }),
  }
}

type RestudyGroupInput = {
  groupId: 'X' | 'Y'
  pre: readonly LearningAnswer[]
  restudied: readonly string[]
  post: readonly LearningAnswer[]
  interrupted?: boolean
}

export function scoreRestudyAllocation(materials: PrivateLearningMaterials, plan: RestudyPlan, responses: readonly RestudyGroupInput[]) {
  if (responses.length > plan.groups.length) return fail()
  const bank = keyed(materials, plan)
  const groups = plan.groups.map((group, index) => {
    const response = responses[index]
    const pre = new Map<string, boolean>()
    const post = new Map<string, boolean>()
    const restudied = response?.restudied ?? []
    if (response) {
      if (group.groupId !== response.groupId || restudied.length > 6
        || new Set(restudied).size !== restudied.length || restudied.some(id => !group.items.includes(id))
        || (restudied.length > 0 && response.pre.length !== group.items.length)
        || (response.post.length > 0 && restudied.length !== 6)
        || (responses[index + 1] && response.post.length !== group.items.length)) return fail()
      if (group.assignedRestudy && restudied.some((id, itemIndex) => id !== group.assignedRestudy![itemIndex])) return fail()
      for (const phase of ['pre', 'post'] as const) {
        response[phase].forEach((answer, answerIndex) => {
          const correct = observed(bank, group.items[answerIndex], answer)
          if (correct !== null) (phase === 'pre' ? pre : post).set(answer.itemId, correct)
        })
      }
    }
    const paired = group.items.filter(id => pre.has(id) && post.has(id))
    const preCorrect = paired.filter(id => pre.get(id)).length
    const postCorrect = paired.filter(id => post.get(id)).length
    const comparable = paired.length >= 10 && !response?.interrupted
    const selected = group.condition === 'selected'
    const availableWeakCount = selected && pre.size > 0 ? [...pre.values()].filter(correct => !correct).length : null
    const restudiedWithPre = restudied.filter(id => pre.has(id))
    const restudiedWeak = restudiedWithPre.filter(id => pre.get(id) === false).length
    const completeSelection = selected && restudied.length === 6 && !response?.interrupted
    return {
      groupId: group.groupId, condition: group.condition,
      preValid: pre.size, postValid: post.size, pairedValid: paired.length, preCorrect, postCorrect,
      preAccuracy: comparable ? preCorrect / paired.length : null,
      postAccuracy: comparable ? postCorrect / paired.length : null,
      gainPP: comparable ? 100 * (postCorrect - preCorrect) / paired.length : null,
      availableWeakCount,
      selectedValidPreCount: selected ? restudiedWithPre.length : null,
      selectedWeakCount: selected ? restudiedWeak : null,
      selectedWeakRate: completeSelection && restudiedWithPre.length >= 5 ? restudiedWeak / restudiedWithPre.length : null,
      selectedWeakCoverage: completeSelection && availableWeakCount ? restudiedWeak / availableWeakCount : null,
    }
  })
  const selectedGain = groups.find(group => group.condition === 'selected')!.gainPP
  const assignedGain = groups.find(group => group.condition === 'assigned')!.gainPP
  return {
    groups,
    gainDifferencePP: selectedGain !== null && assignedGain !== null ? selectedGain - assignedGain : null,
  }
}
