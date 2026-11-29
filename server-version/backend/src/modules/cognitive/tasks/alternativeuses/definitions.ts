import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['fluency', 'flexibility', 'originality']
export const rows: [string, string, 'count' | 'ratio' | 'score' | 'ms', string][] = [
  ['fluency', '有效想法数平均', 'score', '两位评分人的判定相差不超过 1 时取平均，再按该维度可用作品平均。'],
  ['fluencyCount', '有效想法数可用作品', 'count', '本维度有两份可比评分且差异不超过 1 的作品数。'],
  ['flexibility', '用途类别数平均', 'score', '两位评分人的判定相差不超过 1 时取平均，再按该维度可用作品平均。'],
  ['flexibilityCount', '用途类别数可用作品', 'count', '本维度有两份可比评分且差异不超过 1 的作品数。'],
  [
    'originality',
    '题目特定新意平均',
    'score',
    '两位评分人的判定相差不超过 1 时取平均，再按该维度可用作品平均。',
  ],
  ['originalityCount', '题目特定新意可用作品', 'count', '本维度有两份可比评分且差异不超过 1 的作品数。'],
  ['rated', '双评作品数', 'count', '有完整原作答和两份独立编号评分的作品。'],
  ['interrupted', '中断份数', 'count', '采集中断而单列的份数。'],
  ['empty', '没有作答份数', 'count', '明确没有提交作品的份数。'],
  ['compared', '可比评分对', 'count', '同一作品、同一维度两名评分人均给出可判分值。'],
  ['agreements', '完全一致对数', 'count', '可比评分中两份分值完全一致的对数。'],
  ['disputed', '需复核对数', 'count', '两名评分人相差大于 1 的维度，不进入该维度平均。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'alternativeuses',
      unit,
      'descriptive',
      primary.includes(key) ? 'primary' : 'secondary',
      { description },
    ),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['disagreement', '存在需复核的评分', '分差超过 1 的维度先单列。'],
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '材料中断或没有作品时单列；分歧超出约定范围的维度不计平均。'],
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
    reportCaveats: [
      '本档共' + totalTrials + '份正式材料。' + '结合每个维度可用作品、两份独立评分的分歧和作答方式阅读。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [5, 12]),
  standard: profile('standard', 2, [10, 24]),
  research: profile('research', 3, [15, 36]),
}
