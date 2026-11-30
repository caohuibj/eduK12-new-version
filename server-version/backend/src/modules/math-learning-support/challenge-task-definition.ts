import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { bindMathLearningMaterial } from './learning-materials'
import { mathLearningTranscriptKind } from './learning-identity'
import { buildMathLearningTaskProduct, type MathLearningMetricSpec } from './learning-task-product'
import { mathChallengeStateSchema } from './challenge-steps'
import { scoreMathChallenge } from './challenge-scoring'

const testType = 'ml_math_challenge'
const transcript = z.object({
  kind: z.literal(mathLearningTranscriptKind), taskId: z.string().min(1),
  state: mathChallengeStateSchema.extend({ phase: z.literal('finished'), endReason: mathChallengeStateSchema.shape.endReason.unwrap() }),
}).strict()
const rewardPoints = [1, 2, 3] as const
const rewardMeasures = rewardPoints.flatMap((points): MathLearningMetricSpec[] => [
  ['reward' + points + 'Valid', points + ' 点条件有效轮数', 'count', '该虚拟点数条件下实际选择的轮数。'],
  ['reward' + points + 'Higher', points + ' 点条件较高负荷选择', 'count', '该虚拟点数条件下选择较高负荷练习的次数。'],
  ['reward' + points + 'Rate', points + ' 点条件较高负荷选择比例', 'ratio', '该条件的四轮均有有效选择时计算。'],
])
const measures: readonly MathLearningMetricSpec[] = [
  ['validChoices', '有效选择', 'count', '已确认选择的轮数。'],
  ['higherChoices', '较高负荷选择', 'count', '选择较高负荷练习的次数。'],
  ['challengeChoiceRate', '本次较高负荷选择比例', 'ratio', '有效选择至少八轮时计算。'],
  ['calibrated', '形成对照', 'count', '1 表示本次校准形成可用的难度对照。'],
  ['calibrationValid', '校准有效作答', 'count', '校准中实际提交答案的题数。'],
  ['lowerValid', '较低负荷有效执行', 'count', '较低负荷练习的有效答案数。'],
  ['lowerCorrect', '较低负荷答对数', 'count', '较低负荷练习的答对题数。'],
  ['lowerAccuracy', '较低负荷执行正确率', 'ratio', '以实际有效作答为分母。'],
  ['higherValid', '较高负荷有效执行', 'count', '较高负荷练习的有效答案数。'],
  ['higherCorrect', '较高负荷答对数', 'count', '较高负荷练习的答对题数。'],
  ['higherAccuracy', '较高负荷执行正确率', 'ratio', '以实际有效作答为分母。'],
  ['earnedPoints', '活动虚拟点数', 'count', '按本次答对练习及冻结的点数计算。'],
  ...rewardMeasures,
]

export const mathChallengeProduct = buildMathLearningTaskProduct({
  testType, name: '数学挑战选择', summary: '观察本次在不同数学练习之间怎样作选择。',
  taxonomy: '14.06', limitations: ['本次选择可能受任务负荷、点数、疲劳和偏好影响。', 'A/B 卷按各自材料解释。'],
  minutes: [12, 17], measures, primary: ['validChoices', 'higherChoices', 'challengeChoiceRate'],
  trialSchema: transcript,
  qualityDefinitions: {
    noObservation: { key: 'noObservation', label: '没有有效观察', description: '本次没有完成校准作答。' },
    limited: { key: 'limited', label: '记录有限', description: '校准或有效选择不足。' },
  },
  score({ config, trials }) {
    const { material, bindingHash } = bindMathLearningMaterial(testType, config)
    const [raw] = trials
    if (material.test_type !== testType || trials.length > 1 || raw && (raw.trialIndex !== 0
      || raw.payload.taskId !== material.module_id || raw.payload.state.bindingHash !== bindingHash))
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const scored = scoreMathChallenge(material, raw?.payload.state.calibration ?? [], raw?.payload.state.rounds ?? [])
    const calibrationValid = scored.calibration.tiers.reduce((sum, row) => sum + row.valid, 0)
    return { score: 0, showProductIndex: false, metrics: {
      validChoices: scored.validChoices, higherChoices: scored.higherChoices, challengeChoiceRate: scored.challengeChoiceRate,
      calibrated: Number(scored.calibration.status === 'CALIBRATED'), calibrationValid, earnedPoints: scored.earnedPoints,
      lowerValid: scored.lowerExecution.valid, lowerCorrect: scored.lowerExecution.correct, lowerAccuracy: scored.lowerExecution.rate,
      higherValid: scored.higherExecution.valid, higherCorrect: scored.higherExecution.correct, higherAccuracy: scored.higherExecution.rate,
      ...Object.fromEntries(scored.byReward.flatMap(condition => [
        ['reward' + condition.points + 'Valid', condition.valid],
        ['reward' + condition.points + 'Higher', condition.higher],
        ['reward' + condition.points + 'Rate', condition.rate],
      ])),
    }, qualityFlags: { noObservation: calibrationValid === 0, limited: scored.challengeChoiceRate === null } }
  },
})
