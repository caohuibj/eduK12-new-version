import type { MetricDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const metricInfo = {
  pairedCount: {
    label: '完整匹配对数',
    explanation: '两件的辨认均有有效作答，且其中已见图的完整暴露符合要求的物品对数。',
    valueUnit: 'count',
  },
  seenAccuracy: {
    label: '已见图辨认正确率',
    explanation: '完整匹配对中已见图选对数除以配对数。',
    valueUnit: 'ratio',
  },
  unseenAccuracy: {
    label: '未见图辨认正确率',
    explanation: '完整匹配对中未见图选对数除以相同的配对数。',
    valueUnit: 'ratio',
  },
  primingDifference: {
    label: '已见减未见差值',
    explanation: '两种条件正确率相减并换算为百分点。正值表示已见图本次正确率较高；零和负值均按实报告。',
    displayUnit: '个百分点',
  },
  seenCorrect: {
    label: '配对已见图选对数',
    explanation: '完整匹配对中，选对之前看过的物品名称的次数。',
    valueUnit: 'count',
  },
  unseenCorrect: {
    label: '配对未见图选对数',
    explanation: '完整匹配对中，选对之前未看过的物品名称的次数。',
    valueUnit: 'count',
  },
  exposureCount: {
    label: '整图有效暴露数',
    explanation: '时长和帧间隔符合要求、未中断且完成用途判断的整图数。',
    valueUnit: 'count',
  },
  seenUsable: {
    label: '已见图可用作答数',
    explanation: '整图有效暴露且相应辨认有有效作答，尚未要求另一件物品也有作答。',
    valueUnit: 'count',
  },
  unseenUsable: {
    label: '未见图可用作答数',
    explanation: '未见图中选了物品名称或明确表示没有认出的题数，尚未要求配对有效。',
    valueUnit: 'count',
  },
} as const
export const primaryKeys = ['seenAccuracy', 'unseenAccuracy', 'primingDifference']
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  Object.entries(metricInfo).map(([key, m]) => [
    key,
    metric(
      key,
      m.label,
      'perceptual_repetition_priming',
      'valueUnit' in m ? m.valueUnit : 'score',
      key === 'primingDifference' ? 'signed' : 'descriptive',
      primaryKeys.includes(key) ? 'primary' : 'secondary',
      { description: m.explanation },
    ),
  ]),
)
