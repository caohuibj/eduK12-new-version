import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['sameHitRate', 'falseMatchRate']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['sameHitRate', '同人命中率', 'ratio', '同身份已答题中选同人的比例。'],
  ['falseMatchRate', '异人误认率', 'ratio', '不同身份已答题中选同人的比例。'],
  ['sameHits', '同人答对数', 'count', '同一身份不同视角选同人的次数。'],
  ['falseMatches', '异人误认数', 'count', '不同身份选同人的次数。'],
  ['sameAnswered', '已答同人题数', 'count', '选择了同人或异人的同身份题。'],
  ['differentAnswered', '已答异人题数', 'count', '选择了同人或异人的异身份题。'],
  ['offered', '有效区组呈现题数', 'count', '进入计分的同人和异人题总数。'],
  ['skipped', '主动跳过数', 'count', '完整区组中明确选择跳过的次数。'],
  ['validBlocks', '有效区组', 'count', '完整且未中断的正式区组数。'],
  ['excludedBlocks', '排除区组', 'count', '受中断影响的正式区组数。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'faceidentity', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '刺激载入失败时无法开始；切窗或失焦影响该区组。'],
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
    reportCaveats: [
      '本档共' + totalTrials + '个正式区组。' + '分别看同人题认对数、异人误认数、各自的已答题数以及跳过数。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 4]),
  standard: profile('standard', 2, [3, 6]),
  research: profile('research', 3, [4, 9]),
}
