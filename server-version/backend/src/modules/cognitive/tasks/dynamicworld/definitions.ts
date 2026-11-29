import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['relationAccuracy', 'goalRate', 'meanDistance']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['relationAccuracy', '关系识别正确率', 'ratio', '两条直接关系和一条延迟关系中判断正确的比例。'],
  ['goalRate', '目标达成率', 'ratio', '有限行动预算内终点两池都达到目标的系统比例。'],
  ['meanDistance', '终点距目标的平均格数', 'count', '各系统两池终点与目标相差格数的绝对值之和取平均。'],
  ['systems', '有效系统数', 'count', '完整且有效的系统数。'],
  ['identified', '正确识别关系数', 'count', '正确判断的直接或延迟关系数。'],
  ['relationships', '关系判断数', 'count', '实际完成的关系判断数。'],
  ['reachedGoals', '达标系统数', 'count', '两池终点同时达到目标的系统数。'],
  ['controlActions', '实际控制步数', 'count', '控制期实际推进系统的次数。'],
  ['explorationVariety', '探索动作种类累计', 'count', '每个系统中使用过的不同探索动作种类数之和。'],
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
    metric(key, label, 'dynamicworld', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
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
    reportCaveats: ['本档共' + totalTrials + '个正式区组。' + '分别读关系判断、目标达成和终点距离。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 6]),
  standard: profile('standard', 2, [4, 12]),
  research: profile('research', 3, [6, 18]),
}
