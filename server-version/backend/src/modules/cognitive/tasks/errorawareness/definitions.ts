import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['detectionRate', 'falseAlarmRate']
export const rows: [string, string, 'count' | 'ms' | 'ratio', string][] = [
  ['detectionRate', '实际错误的觉察率', 'ratio', '有效判断的实际错误中，主动标记自己选错的比例。'],
  ['falseAlarmRate', '正确选择的误报率', 'ratio', '有效判断的实际正确选择中，被误标为选错的比例。'],
  [
    'answeredCount',
    '合格方向作答数',
    'count',
    '方向呈现符合时序、没有抢答或中断且在时限内给出方向选择的题数。',
  ],
  ['errorCount', '实际方向错误', 'count', '合格方向作答中，所选方向与冻结中心箭头相反的题数。'],
  ['omittedCount', '方向漏答', 'count', '方向呈现合格，作答时限内未给出选择。'],
  [
    'excludedCount',
    '技术或提前反应排除数',
    'count',
    '提前按键、短于150毫秒、中断或实际呈现时序超出容差的题数。',
  ],
  ['correctCount', '实际方向正确', 'count', '合格中央箭头方向选择中答对的次数。'],
  [
    'missingJudgments',
    '缺失或中断判断',
    'count',
    '已有合格方向选择，判断屏迟于反应结束250毫秒、判断超时或判断时失焦的次数。',
  ],
  ['unsureCount', '明确表示不能确定', 'count', '在时限内选择不能确定的次数，作为有效报告保留。'],
  ['ratedErrors', '有判断的实际错误数', 'count', '实际答错且有有效自我判断的次数，是错误觉察率的分母。'],
  ['ratedCorrect', '有判断的实际正确数', 'count', '实际答对且有有效自我判断的次数，是误报率的分母。'],
  ['detectedErrors', '明确觉察到的错误数', 'count', '实际答错且明确选择觉得选错。'],
  ['falseAlarms', '误标错误次数', 'count', '实际答对却明确选择觉得选错。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'error_awareness',
      unit,
      'descriptive',
      primary.includes(key) ? 'primary' : 'secondary',
      { description },
    ),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noUsableResponses', '没有有效自我判断', '缺少能够与合格方向选择配对的判断。'],
    ['insufficientErrors', '实际错误机会不足', '有判断的实际错误少于4题，觉察率暂不估计。'],
    ['insufficientCorrect', '实际正确机会不足', '有判断的实际正确少于4题，误报率暂不估计。'],
    ['hasLoss', '有遗漏或排除', '查看方向遗漏、排除和判断缺失数。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
function profile(
  name: CognitiveProfile,
  totalTrials: number,
  estimatedMinutes: [number, number],
): CognitiveProfileDefinition {
  return {
    profile: name,
    estimatedMinutes,
    configPatch: { totalTrials },
    reportCaveats: ['共' + totalTrials + '题。先看实际错误和正确各有几次，再结合错误觉察和误报两项阅读。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 32, [2, 6]),
  standard: profile('standard', 96, [4, 12]),
  research: profile('research', 192, [7, 22]),
}
