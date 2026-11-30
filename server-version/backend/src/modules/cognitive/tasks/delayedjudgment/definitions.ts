import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['predictionAuc', 'recallRate']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['predictionAuc', '学习预测区分面积', 'ratio', '成功回忆项目的预测高于未成功项目的成对比例，同档计半。'],
  ['recallRate', '实际线索回忆率', 'ratio', '正确输入配对词占全部正式线索的比例。'],
  ['items', '预测回忆配对数', 'count', '有逐项预测和终测的项目数。'],
  ['recalled', '正确回忆项目', 'count', '输入与冻结配对词一致的项目数。'],
  ['notRecalled', '未成功回忆项目', 'count', '输入不匹配或主动选择想不起来的项目数。'],
  ['blankCount', '主动未答', 'count', '选择想不起来的项目数。'],
  ['validBlocks', '有效区组', 'count', '全过程完成且呈现与时序合格的区组数。'],
  [
    'excludedBlocks',
    '中断或时序异常区组',
    'count',
    '存在切窗、失焦或定时显示异常的区组，保留原始记录并排除其测量结果。',
  ],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'delayedjudgment',
      unit,
      'descriptive',
      primary.includes(key) ? 'primary' : 'secondary',
      { description },
    ),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效区组', '所有区组均因测量条件不足而排除。'],
    ['excluded', '部分区组被排除', '中断或定时呈现超出协议容差的区组单列。'],
    ['sparse', '有效机会不足', '有指标缺少规定的机会数，请结合分母阅读。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
function profile(
  profile: CognitiveProfile,
  totalTrials: number,
  estimatedMinutes: [number, number],
): CognitiveProfileDefinition {
  return {
    profile,
    estimatedMinutes,
    configPatch: { totalTrials },
    reportCaveats: ['本档共' + totalTrials + '个正式区组。' + '同时读回忆率、正确与未回忆数及预测区分度。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 6]),
  standard: profile('standard', 2, [4, 12]),
  research: profile('research', 3, [6, 18]),
}
