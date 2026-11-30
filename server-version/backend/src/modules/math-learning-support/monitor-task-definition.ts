import { z } from 'zod'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { bindMathLearningMaterial } from './learning-materials'
import { mathLearningTranscriptKind } from './learning-identity'
import { buildMathLearningTaskProduct, type MathLearningMetricSpec } from './learning-task-product'
import { mathMonitorStateSchema, scoreMathMonitor } from './monitor-steps'

const testType = 'ml_math_monitor'
const transcript = z.object({
  kind: z.literal(mathLearningTranscriptKind), taskId: z.string().min(1),
  state: mathMonitorStateSchema.extend({ phase: z.literal('finished'), endReason: mathMonitorStateSchema.shape.endReason.unwrap() }),
}).strict()
const examples = [1, 2].flatMap((index): MathLearningMetricSpec[] => [
  ['example' + index + 'Item', '回看题号', 'count', '回看条目在本次任务中的题号。'],
  ['example' + index + 'Judgment', '回看把握', 'ratio', '该题提交答案之前的把握。'],
  ['example' + index + 'Correct', '回看是否答对', 'count', '1 表示该题答对，0 表示未答对。'],
])
const measures: readonly MathLearningMetricSpec[] = [
  ['validAnswers', '有效答题数', 'count', '本次实际选择答案的题数。'],
  ['correctAnswers', '答对题数', 'count', '本次有效答案中答对的题数。'],
  ['accuracy', '规则应用正确率', 'ratio', '使用所有有效答题结果，答题数为零时留空。'],
  ['pairedN', '已配对题数', 'count', '同题内把握判断和作答均有效的题数。'],
  ['planned', '原定题数', 'count', '本卷原定八道正式题。'],
  ['exposureValid', '学习过程完整', 'count', '1 表示完整呈现固定学习卡。'],
  ['brier', '概率预测误差（Brier）', 'score', '均方预测误差，范围 0–1。'],
  ['biasPP', '平均偏差（百分点）', 'score', '把握减去实际结果的平均值。正负分别表示平均偏高和偏低。'],
  ['absoluteErrorPP', '平均绝对差（百分点）', 'score', '每题把握与实际结果之差的绝对值的平均值。'],
  ['auc', '区分正确和错误的把握排序（AUC）', 'score', '须有答对和未答对两类；同一把握在配对中记 0.5。'],
  ...examples,
]

export const mathMonitorProduct = buildMathLearningTaskProduct({
  testType, name: '数学新规则学习判断', summary: '先估计自己对新规则的把握，再用一道练习核对。',
  taxonomy: '14.06', limitations: ['这些数值描述本次规则练习。', '学习须完整且至少有六题有效配对才报告校准。'],
  minutes: [10, 12], measures, primary: ['accuracy', 'pairedN', 'brier', 'biasPP'],
  trialSchema: transcript,
  qualityDefinitions: {
    noObservation: { key: 'noObservation', label: '无有效答题', description: '本次未获得有效规则应用答案。' },
    limited: { key: 'limited', label: '校准资料有限', description: '学习中断或有效配对不足。' },
    oneOutcomeCategory: { key: 'oneOutcomeCategory', label: '仅一种作答结果', description: '没有可比较的答对和未答对题对。' },
    exposureInterrupted: { key: 'exposureInterrupted', label: '学习卡呈现中断', description: '保留有效答题结果，校准指标留空。' },
  },
  score({ config, trials }) {
    const { material, bindingHash } = bindMathLearningMaterial(testType, config)
    const [raw] = trials
    if (material.test_type !== testType || trials.length > 1 || raw && (raw.trialIndex !== 0
      || raw.payload.taskId !== material.module_id || raw.payload.state.bindingHash !== bindingHash))
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    const { examples, ...metrics } = scoreMathMonitor(material, raw?.payload.state.rows ?? [], raw?.payload.state.exposureValid ?? false)
    return { score: 0, showProductIndex: false, metrics: { ...metrics,
      ...Object.fromEntries([1, 2].flatMap(index => {
        const row = examples[index - 1]
        return [['example' + index + 'Item', row?.index ?? null], ['example' + index + 'Judgment', row?.p ?? null],
          ['example' + index + 'Correct', row ? Number(row.correct) : null]]
      })),
    }, qualityFlags: {
      noObservation: metrics.accuracy === null, limited: metrics.brier === null, exposureInterrupted: !metrics.exposureValid,
      oneOutcomeCategory: metrics.brier !== null && metrics.auc === null,
    } }
  },
})
