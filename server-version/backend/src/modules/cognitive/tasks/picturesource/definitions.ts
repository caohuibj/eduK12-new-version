import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['sourceAccuracy', 'hitRate', 'falseAlarmRate']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  [
    'sourceAccuracy',
    '已认出旧图的来源正确率',
    'ratio',
    '正确报出册名的旧图数除以正确认出的旧图数；记不清保留在分母。',
  ],
  ['hitRate', '旧图命中率', 'ratio', '旧图判断为见过的比例。'],
  ['falseAlarmRate', '新图误认率', 'ratio', '新图判断为见过的比例。'],
  ['oldItems', '旧图机会数', 'count', '再认时属于本组学习材料的图数。'],
  ['newItems', '新图机会数', 'count', '再认时本组未学习过的图数。'],
  ['hits', '认出的旧图数', 'count', '旧图判断为见过的次数。'],
  ['falseAlarms', '误认的新图数', 'count', '新图判断为见过的次数。'],
  ['sourceHits', '来源判断正确数', 'count', '认出旧图且正确报出来源的次数。'],
  ['sourceOpportunities', '可判断来源的旧图数', 'count', '正确认出的旧图数。'],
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
    metric(key, label, 'picturesource', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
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
    reportCaveats: ['本档共' + totalTrials + '个正式区组。' + '同时看旧图命中、新图误认及可判断来源的旧图数。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 6]),
  standard: profile('standard', 2, [4, 12]),
  research: profile('research', 3, [6, 18]),
}
