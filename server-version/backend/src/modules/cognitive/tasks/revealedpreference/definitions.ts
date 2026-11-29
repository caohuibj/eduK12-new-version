import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['garpViolations', 'repeatConsistency']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['garpViolations', 'GARP违反有序对', 'count', 'X直接或间接显示优于Y，但按Y价格X严格便宜的组内有序对数。'],
  [
    'repeatConsistency',
    '重复预算选择一致率',
    'ratio',
    '价格及预算完全相同的重复机会中，两种商品数量均相同的比例。',
  ],
  ['purchases', '预算选择轮数', 'count', '实际选择了组合的轮数。'],
  ['unspent', '有余分的选择', 'count', '所选组合的支出低于本轮预算的轮数。'],
  ['comparisons', '候选有序对', 'count', '同一组内所有不同轮次构成的有序比较数。'],
  ['reachablePairs', '可达有序对', 'count', '在该组显示偏好关系传递闭包中可达的有序对。'],
  ['repeatedBudgets', '重复预算比较数', 'count', '同组同价格同预算的重复对数。'],
  ['sameChoice', '相同组合重复数', 'count', '重复预算中选择完全相同组合的对数。'],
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
      'revealedpreference',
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
    reportCaveats: ['本档共' + totalTrials + '个正式区组。' + '先看总选择和可比对数，再读违反数及重复选择。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 6]),
  standard: profile('standard', 2, [4, 12]),
  research: profile('research', 3, [6, 18]),
}
