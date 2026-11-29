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
  zeroCount: {
    label: '同位置（0°）有效题数',
    valueUnit: 'count',
    explanation: '同位置（0°）实际有效题数。',
  },
  zeroCorrect: {
    label: '同位置（0°）选对数',
    valueUnit: 'count',
    explanation: '同位置（0°）选对的有效题数。',
  },
  zeroAccuracy: {
    label: '同位置（0°）正确率',
    valueUnit: 'ratio',
    explanation: '同位置（0°）选对数除以该条件有效题数，分母为零时留空。',
  },
  quarterCount: {
    label: '转到侧面（90°）有效题数',
    valueUnit: 'count',
    explanation: '转到侧面（90°）实际有效题数。',
  },
  quarterCorrect: {
    label: '转到侧面（90°）选对数',
    valueUnit: 'count',
    explanation: '转到侧面（90°）选对的有效题数。',
  },
  quarterAccuracy: {
    label: '转到侧面（90°）正确率',
    valueUnit: 'ratio',
    explanation: '转到侧面（90°）选对数除以该条件有效题数，分母为零时留空。',
  },
  oppositeCount: {
    label: '转到对面（180°）有效题数',
    valueUnit: 'count',
    explanation: '转到对面（180°）实际有效题数。',
  },
  oppositeCorrect: {
    label: '转到对面（180°）选对数',
    valueUnit: 'count',
    explanation: '转到对面（180°）选对的有效题数。',
  },
  oppositeAccuracy: {
    label: '转到对面（180°）正确率',
    valueUnit: 'ratio',
    explanation: '转到对面（180°）选对数除以该条件有效题数，分母为零时留空。',
  },
  shiftedCount: {
    label: '改变视角有效题数',
    valueUnit: 'count',
    explanation: '改变视角条件下可计入的实际作答数。',
  },
  selfChoiceCount: {
    label: '误选原位置图次数',
    valueUnit: 'count',
    explanation: '需要改变观察位置时，选到自己原来位置视图的次数。',
  },
  selfChoiceRate: {
    label: '转换题误选原位置图比例',
    valueUnit: 'ratio',
    explanation: '误选原位置图次数除以改变视角的有效题数，分母为零时留空。',
  },
}
export const primaryKeys = ['zeroAccuracy', 'quarterAccuracy', 'oppositeAccuracy', 'selfChoiceRate']
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  Object.entries(metricInfo).map(([key, m]) => [
    key,
    metric(
      key,
      m.label,
      'perspective_taking',
      m.valueUnit,
      'descriptive',
      primaryKeys.includes(key) ? 'primary' : 'secondary',
      { description: m.explanation },
    ),
  ]),
)
