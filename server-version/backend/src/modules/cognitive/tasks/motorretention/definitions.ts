import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['trainingGain', 'retentionChange', 'transferDifference']
export const rows: [string, string, 'count' | 'ratio' | 'ms' | 'score', string][] = [
  ['initialCorrect', '首次训练正确序列数', 'count', '第一天首段完成的整组正确数。'],
  ['finalTrainingCorrect', '末次训练正确序列数', 'count', '第一天末段完成的整组正确数。'],
  ['trainingGain', '训练首末变化', 'score', '末段减去首段的正确序列数量。'],
  ['returnTrainedCorrect', '复测练过序列平均数', 'score', '复测中熟悉序列各段正确组数的均值。'],
  ['returnNovelCorrect', '复测未练序列平均数', 'score', '复测中新序列各段正确组数的均值。'],
  ['retentionChange', '隔日保持变化', 'score', '复测首段熟悉序列正确数减去训练末段。'],
  ['transferDifference', '练过与未练条件差', 'score', '复测熟悉序列每段正确均值减去新序列。'],
  ['trainingErrorRate', '训练按键错误率', 'ratio', '训练错位按键占全部有效按键的比例。'],
  ['returnErrorRate', '复测按键错误率', 'ratio', '复测错位按键占全部有效按键的比例。'],
  ['intervalHours', '实时间隔（小时）', 'score', '服务器记录的首访封存至复测开始所经过的小时数。'],
  ['validBlocks', '有效记录数', 'count', '满足当前协议的完整材料或访次数。'],
  ['excludedBlocks', '排除记录数', 'count', '因时序、缺访或中断而排除的材料或访次数。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'motorretention', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '只有完整训练和合格时间窗口内的完整复测才计算保持和迁移。'],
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
    configPatch: { totalTrials, boutsPerVisit: { experience: 4, standard: 6, research: 8 }[profile] },
    reportCaveats: [
      '本档共' + totalTrials + '个访次。' + '先看各访次完整序列数和错误率，再在足够间隔下比较练过和未练序列。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 2, [4, 8]),
  standard: profile('standard', 2, [6, 12]),
  research: profile('research', 2, [8, 16]),
}
