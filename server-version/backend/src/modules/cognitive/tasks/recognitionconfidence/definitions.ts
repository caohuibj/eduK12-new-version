import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['type2Auc', 'accuracy']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['type2Auc', '信心辨别面积', 'ratio', '随机各取一次正确和错误判断，正确判断信心较高的比例，同档计半。'],
  ['accuracy', '再认正确率', 'ratio', '所有合格区组中旧新判断的正确比例。'],
  ['judgments', '再认判断数', 'count', '参与一级再认计分的正式判断数。'],
  ['hits', '旧词命中', 'count', '旧词判断为见过的次数。'],
  ['falseAlarms', '新词误认', 'count', '新词判断为见过的次数。'],
  ['correctRated', '有信心记录的正确判断', 'count', '形成二型ROC正例的判断数。'],
  ['errorRated', '有信心记录的错误判断', 'count', '形成二型ROC负例的判断数。'],
  ['missingConfidence', '跳过信心判断', 'count', '给出旧新判断后选择跳过信心等级的次数。'],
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
      'recognitionconfidence',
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
    reportCaveats: [
      '本档共' + totalTrials + '个正式区组。' + '先看一级再认正确率和两侧的有效数，再读信心辨别。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 6]),
  standard: profile('standard', 2, [4, 12]),
  research: profile('research', 3, [6, 18]),
}
