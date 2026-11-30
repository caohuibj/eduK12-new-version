import { canonicalHash, retainImmutableCanonicalValue } from '../../assessment-runtime/canonical'
import { seededRandom, shuffleInPlace } from '../../cognitive/randomization-primitives'
import {
  LearningProtocolError, PRIVATE_STUDENT_BANK_SHA256,
  type LearningBand, type LearningForm, type LearningTask, type PrivateLearningMaterials,
} from './materials'

import m04FeedbackPolicy from './m04-feedback.v1.json'

export const m04FeedbackPolicyHash = canonicalHash(m04FeedbackPolicy)

type Difficulty = 1 | 2 | 3
const difficulties: Difficulty[] = [1, 2, 3]
const ratios = [1, 2, 3] as const
export type RewardRatio = typeof ratios[number]
export type LearningPlanScope = { task: LearningTask; band: LearningBand; form: LearningForm; seed: string }

export function freezeArithmeticPlan(materials: PrivateLearningMaterials, scope: LearningPlanScope & { task: 'M01' | 'M02' }) {
  const items = materials[scope.task].filter(item => item.band === scope.band && item.form === scope.form)
    .sort((a, b) => a.id.localeCompare(b.id, 'en'))
  const plans = difficulties.map(difficulty => {
    const stage = (key: 'PRACTICE' | 'CALIBRATE' | 'TASK') =>
      items.filter(item => item.difficulty === difficulty && item.stage === key).map(item => item.id)
    const practice = stage('PRACTICE')
    const calibration = stage('CALIBRATE')
    const formal = stage('TASK')
    if (practice.length !== 4 || calibration.length !== 8 || formal.length !== 48)
      throw new LearningProtocolError('REFERENCE_MISMATCH')
    return { difficulty, demo: practice[2], practice: practice.slice(0, 2), calibration, formal }
  })
  const practice = [0, 1].flatMap(index => plans.map(plan => plan.practice[index]))
  const calibration = Array.from({ length: 8 }, (_, index) => plans.map(plan => plan.calibration[index])).flat()
  const offers = scope.task === 'M01'
    ? shuffleInPlace(ratios.flatMap(rewardRatio => (['left', 'right', 'left', 'right'] as const)
      .map(hardSide => ({ rewardRatio, hardSide }))), seededRandom(scope.seed, 'M01-reward-side')) : []
  const unsigned = { ...scope, materialDigest: PRIVATE_STUDENT_BANK_SHA256, plans, practice, calibration, offers }
  return retainImmutableCanonicalValue({ ...unsigned, planHash: canonicalHash(unsigned) })
}

function associationPool(materials: PrivateLearningMaterials, scope: LearningPlanScope & { task: 'M03' | 'M04' }) {
  const items = materials[scope.task].filter(item => item.band === scope.band && item.form === scope.form)
    .sort((a, b) => a.listIndex - b.listIndex)
  const practice = items.filter(item => item.stage === 'PRACTICE').map(item => item.id)
  const candidates = items.filter(item => item.stage === 'FORMAL').map(item => item.id)
  if (practice.length !== 4 || candidates.length !== 28) throw new LearningProtocolError('REFERENCE_MISMATCH')
  return { practice, formal: candidates.slice(0, 24) }
}

export function freezeJudgmentPlan(materials: PrivateLearningMaterials, scope: LearningPlanScope & { task: 'M03' }) {
  const { practice, formal } = associationPool(materials, scope)
  const groups = Array.from({ length: 4 }, (_, index) =>
    shuffleInPlace(formal.slice(index * 6, (index + 1) * 6), seededRandom(scope.seed, 'M03-study-' + index)))
  const testOrder = shuffleInPlace([...formal], seededRandom(scope.seed, 'M03-recognition'))
  const unsigned = { ...scope, materialDigest: PRIVATE_STUDENT_BANK_SHA256, practice, groups, testOrder }
  return retainImmutableCanonicalValue({ ...unsigned, planHash: canonicalHash(unsigned) })
}

export function freezeRestudyPlan(materials: PrivateLearningMaterials, scope: LearningPlanScope & { task: 'M04' }) {
  const { practice, formal } = associationPool(materials, scope)
  const ordered = shuffleInPlace(formal, seededRandom(scope.seed, 'M04-items'))
  const selectedFirst = seededRandom(scope.seed, 'M04-condition-order')() < 0.5
  const selectedX = seededRandom(scope.seed, 'M04-group-assignment')() < 0.5
  const groups = (['X', 'Y'] as const).map((groupId, index) => {
    const items = ordered.slice(index * 12, (index + 1) * 12)
    const condition = (groupId === 'X') === selectedX ? 'selected' as const : 'assigned' as const
    const assignedRestudy = condition === 'assigned'
      ? shuffleInPlace([...items], seededRandom(scope.seed, 'M04-assigned-' + groupId)).slice(0, 6) : null
    return { groupId, condition, items, assignedRestudy }
  })
  if (selectedFirst !== selectedX) groups.reverse()
  const unsigned = { ...scope, materialDigest: PRIVATE_STUDENT_BANK_SHA256, practice, groups, feedbackPolicyHash: m04FeedbackPolicyHash }
  return retainImmutableCanonicalValue({ ...unsigned, planHash: canonicalHash(unsigned) })
}

export type ArithmeticPlan = ReturnType<typeof freezeArithmeticPlan>
export type JudgmentPlan = ReturnType<typeof freezeJudgmentPlan>
export type RestudyPlan = ReturnType<typeof freezeRestudyPlan>
