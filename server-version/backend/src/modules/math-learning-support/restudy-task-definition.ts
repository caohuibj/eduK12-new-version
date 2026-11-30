import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { bindMathLearningMaterial } from './learning-materials'
import { mathLearningTranscriptKind } from './learning-identity'
import { buildMathLearningTaskProduct, type MathLearningMetricSpec } from './learning-task-product'
import { mathRestudyStateSchema } from './restudy-steps'
import { scoreMathRestudy } from './restudy-scoring'

const testType = 'ml_math_restudy'
const transcript = z.object({
  kind: z.literal(mathLearningTranscriptKind), taskId: z.string().min(1),
  state: mathRestudyStateSchema.extend({ phase: z.literal('finished'), endReason: mathRestudyStateSchema.shape.endReason.unwrap() }),
}).strict()
const roundMetrics = [
  ['preValid', '前测有效答题数', 'count', '本轮前测实际选择答案的题数。'],
  ['preCorrect', '前测答对数', 'count', '本轮前测有效答案中答对的题数。'],
  ['preAccuracy', '前测正确率', 'ratio', '前测至少九题有效作答才计算。'],
  ['postValid', '后测有效答题数', 'count', '本轮后测实际选择答案的题数。'],
  ['postCorrect', '后测答对数', 'count', '本轮后测有效答案中答对的题数。'],
  ['postAccuracy', '后测正确率', 'ratio', '后测至少九题有效作答才计算。'],
  ['pairedN', '已配对题数', 'count', '同一个规则的前后测均有有效作答。'],
  ['pairedGainPp', '配对变化（百分点）', 'score', '完成本轮、有效呈现学习和重学卡且至少九题配对才计算。'],
  ['selectedN', '重学卡数', 'count', '本轮已冻结的重学卡数量。'],
  ['weakN', '前测观察到的错误数', 'count', '使用有效前测中实际答错的题数。'],
  ['selectedWeakN', '重学卡中对应前测错误数', 'count', '已选重学卡中，前测实际答错的数量。'],
  ['selectedMissingN', '重学卡中对应前测缺失数', 'count', '已选重学卡中，前测未有效作答的数量。'],
  ['weakSelectionCoverage', '选择覆盖观察到的错误', 'ratio', '自选轮中，选择覆盖的前测错误数除以至多四个可观察错误。'],
  ['feedbackViews', '回看的前测题数', 'count', '重学开始前自愿查看过答案的不同前测题数。'],
] as const satisfies readonly MathLearningMetricSpec[]
const conditions = [{ key: 'self', label: '自选' }, { key: 'assigned', label: '指定' }] as const
const metricName = (condition: 'self' | 'assigned', key: string) => condition + key[0].toUpperCase() + key.slice(1)
const measures: MathLearningMetricSpec[] = conditions.flatMap(({ key: condition, label: name }) => roundMetrics.map(([key, label, unit, description]) =>
  [metricName(condition, key), name + '轮' + label, unit, description]))
measures.push(
  ['gainDifferencePp', '两轮配对变化差（百分点）', 'score', '同一天两轮均有可解释配对变化时，计算自选轮减指定轮。'],
  ['crossDay', '跨日继续', 'count', '以本次冻结的施测地点时区判断轮间是否跨日。'],
)

export const mathRestudyProduct = buildMathLearningTaskProduct({
  testType, name: '数学重学选择与表现变化', summary: '记录这次如何分配重学时间，以及两轮练习前后的变化。',
  taxonomy: '14.06',
  limitations: ['前测答案的自愿回看也可能帮助记忆。', '两轮使用不同输入，材料、先后次序和短时记忆均可能影响结果。'],
  minutes: [22, 25], measures,
  primary: ['selfPairedGainPp', 'assignedPairedGainPp', 'gainDifferencePp', 'selfWeakSelectionCoverage'],
  trialSchema: transcript,
  qualityDefinitions: {
    noObservation: { key: 'noObservation', label: '无有效答题', description: '本次前后测没有有效答案。' },
    limited: { key: 'limited', label: '配对资料有限', description: '至少一轮未达到配对变化的报告条件。' },
    crossDay: { key: 'crossDay', label: '跨日继续', description: '两轮分别报告，差值留空。' },
    segmentLimit: { key: 'segmentLimit', label: '本段到时', description: '保留到时前已经提交的反应。' },
  },
  score({ config, trials }) {
    const { material, bindingHash } = bindMathLearningMaterial(testType, config)
    const [raw] = trials
    if (!config.administrationTimeZone || material.test_type !== testType || trials.length > 1 || raw && (raw.trialIndex !== 0
      || raw.payload.taskId !== material.module_id || raw.payload.state.bindingHash !== bindingHash
      || raw.payload.state.timeZone !== config.administrationTimeZone))
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const result = scoreMathRestudy(material, raw?.payload.state.rounds ?? [], config.administrationTimeZone)
    return { score: 0, showProductIndex: false,
      metrics: { gainDifferencePp: result.gainDifferencePp, crossDay: Number(result.crossDay),
        ...Object.fromEntries(conditions.flatMap(({ key }) => roundMetrics.map(([metric]) => [metricName(key, metric), result[key][metric]]))),
      },
      qualityFlags: {
        noObservation: !result.self.preValid && !result.self.postValid && !result.assigned.preValid && !result.assigned.postValid,
        limited: result.self.pairedGainPp === null || result.assigned.pairedGainPp === null,
        crossDay: result.crossDay, segmentLimit: raw?.payload.state.endReason === 'SEGMENT_TIME_LIMIT',
      } }
  },
})
