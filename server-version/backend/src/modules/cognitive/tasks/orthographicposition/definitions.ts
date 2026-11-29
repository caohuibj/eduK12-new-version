import type { MetricDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const metricInfo: Record<
  string,
  { label: string; explanation: string; valueUnit: 'ratio' | 'count' }
> = {
  validCount: {
    label: '有效作答数',
    valueUnit: 'count',
    explanation: '选了一个选项且没有中断的正式题数。',
  },
  horizontalCount: {
    label: '左右结构有效题数',
    valueUnit: 'count',
    explanation: '左右结构实际有效题数。',
  },
  horizontalCorrect: {
    label: '左右结构选对数',
    valueUnit: 'count',
    explanation: '左右结构选对的有效题数。',
  },
  horizontalAccuracy: {
    label: '左右结构正确率',
    valueUnit: 'ratio',
    explanation: '左右结构选对数除以该条件有效题数，分母为零时留空。',
  },
  verticalCount: {
    label: '上下结构有效题数',
    valueUnit: 'count',
    explanation: '上下结构实际有效题数。',
  },
  verticalCorrect: {
    label: '上下结构选对数',
    valueUnit: 'count',
    explanation: '上下结构选对的有效题数。',
  },
  verticalAccuracy: {
    label: '上下结构正确率',
    valueUnit: 'ratio',
    explanation: '上下结构选对数除以该条件有效题数，分母为零时留空。',
  },
  illegalCount: {
    label: '不合适位置有效题数',
    valueUnit: 'count',
    explanation: '不合适位置条件下可计入的实际作答数。',
  },
  illegalAccepted: {
    label: '误接纳数',
    valueUnit: 'count',
    explanation: '位置不合适的拟字，被选为合适的次数。',
  },
  illegalAcceptanceRate: {
    label: '不合适位置误接纳率',
    valueUnit: 'ratio',
    explanation: '误接纳数除以不合适位置的有效题数，分母为零时留空。',
  },
}
export const primaryKeys = ['horizontalAccuracy', 'verticalAccuracy', 'illegalAcceptanceRate']
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  Object.entries(metricInfo).map(([key, m]) => [
    key,
    metric(
      key,
      m.label,
      'orthographic_position',
      m.valueUnit,
      'descriptive',
      primaryKeys.includes(key) ? 'primary' : 'secondary',
      { description: m.explanation },
    ),
  ]),
)
