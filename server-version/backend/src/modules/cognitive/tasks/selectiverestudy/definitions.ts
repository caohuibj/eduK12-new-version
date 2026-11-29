import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['gainDifference', 'weakPicks']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  [
    'gainDifference',
    '两种安排的收益差',
    'ratio',
    '自选条件前后回忆率变化减指定条件变化，无实际选择时暂不显示。',
  ],
  ['weakPicks', '重学初次未答对的项目次数', 'count', '按实际选择时段计，同一项目可多次贡献。'],
  ['itemsPerArm', '每个条件的项目数', 'count', '各条件首次和终测共有的项目数。'],
  ['selfInitial', '自选轮初次正确', 'count', '自选条件第一次线索回忆正确数。'],
  ['selfFinal', '自选轮终测正确', 'count', '自选条件最后一次回忆正确数。'],
  ['fixedInitial', '指定轮初次正确', 'count', '指定条件初测正确数。'],
  ['fixedFinal', '指定轮终测正确', 'count', '指定条件终测正确数。'],
  ['opportunities', '可选时段', 'count', '给定选择机会总数。'],
  ['picks', '实际选择次数', 'count', '截止前主动选定的时段数。'],
  ['repeatedPicks', '重复选择次数', 'count', '一个自选区段中再次选同项的次数。'],
  ['selfGain', '自选条件回忆率变化', 'ratio', '自选轮终测减初测的回忆率。'],
  ['fixedGain', '指定条件回忆率变化', 'ratio', '指定轮终测减初测的回忆率。'],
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
      'selectiverestudy',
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
    reportCaveats: ['本档共' + totalTrials + '个正式区组。' + '同时看选择机会、重复选择与两种安排的前后回忆。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 6]),
  standard: profile('standard', 2, [4, 12]),
  research: profile('research', 3, [6, 18]),
}
