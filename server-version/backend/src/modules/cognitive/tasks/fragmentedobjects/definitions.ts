import type { MetricDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primaryKeys = ['medianFirstLevel', 'recognizedCount', 'wholeAccuracy']
export const metricInfo = {
  validCount: {
    label: '有效完成图数',
    explanation: '完成正式命名或明确表示没有认出的图数。',
    valueUnit: 'count',
  },
  fragmentCount: { label: '补全图有效题数', explanation: '分级补全条件中完成的图数。', valueUnit: 'count' },
  recognizedCount: {
    label: '补全图认出数',
    explanation: '在第1至4级说出词表接受名称的图数。',
    valueUnit: 'count',
  },
  unrecognizedCount: {
    label: '完整后仍未认出数',
    explanation: '补全到第4级，仍没有给出词表接受名称的图数。',
    valueUnit: 'count',
  },
  medianFirstLevel: {
    label: '首次认出的中位级别',
    explanation:
      '只取已认出的图，按第一次正确时的级别（1至4）求中位数。偶数张取中间两个级别的平均；没有认出时留空。',
    displayUnit: '级',
  },
  wholeCount: {
    label: '独立整图有效题数',
    explanation: '首次呈现即完整的另一组图中，完成命名或明确没有认出的题数。',
    valueUnit: 'count',
  },
  wholeCorrect: {
    label: '独立整图命名正确数',
    explanation: '独立整图中，首次作答符合冻结名称表的图数。',
    valueUnit: 'count',
  },
  wholeAccuracy: {
    label: '独立整图命名正确率',
    explanation: '独立整图命名正确数除以其有效题数。零分母时留空。',
    valueUnit: 'ratio',
  },
  firstAt1: {
    label: '第1级首次认出数',
    explanation: '补全图第一次命名正确发生在第1级的图数。',
    valueUnit: 'count',
  },
  firstAt2: {
    label: '第2级首次认出数',
    explanation: '补全图第一次命名正确发生在第2级的图数。',
    valueUnit: 'count',
  },
  firstAt3: {
    label: '第3级首次认出数',
    explanation: '补全图第一次命名正确发生在第3级的图数。',
    valueUnit: 'count',
  },
  firstAt4: {
    label: '第4级首次认出数',
    explanation: '补全图第一次命名正确发生在第4级的图数。',
    valueUnit: 'count',
  },
  verbatimCount: {
    label: '由他人照录图数',
    explanation: '本次有效图中，由他人按学生原话输入的图数。',
    valueUnit: 'count',
  },
} as const
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  Object.entries(metricInfo).map(([k, m]) => [
    k,
    metric(
      k,
      m.label,
      'visual_object_recognition',
      'valueUnit' in m ? m.valueUnit : 'level',
      'descriptive',
      primaryKeys.includes(k) ? 'primary' : 'secondary',
      {
        description: m.explanation,
        ...(k === 'medianFirstLevel' ? { valueType: 'number', precision: 1 } : {}),
      },
    ),
  ]),
)
