import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['meaningfulAccuracy', 'novelAccuracy', 'agreement']
export const rows: [string, string, 'count' | 'ratio' | 'score', string][] = [
  [
    'meaningfulAccuracy',
    '有意义手势一致判定正确率',
    'ratio',
    '对应类别中双方一致判为符合的维度数除以一致维度数，分歧维度单列。',
  ],
  [
    'novelAccuracy',
    '无意义手势一致判定正确率',
    'ratio',
    '对应类别中双方一致判为符合的维度数除以一致维度数，分歧维度单列。',
  ],
  ['agreement', '两位观察者一致率', 'ratio', '两位观察者对手形、方向、顺序三项逐一一致的次数除以已比较次数。'],
  ['disputed', '评分分歧数', 'count', '两位不同观察者独立判断不一致的特征数。'],
  ['meaningfulN', '有意义手势一致维度数', 'count', '仅统计本条件中明确定义并完成核对的观察机会。'],
  ['novelN', '无意义手势一致维度数', 'count', '仅统计本条件中明确定义并完成核对的观察机会。'],
  ['validItems', '可判定项目数', 'count', '完整观察且按本版本规则可判定的项目数。'],
  ['unavailable', '未能观察的项目数', 'count', '明确标为未能施测或无法核实的项目数；不计入正确率。'],
  ['interrupted', '中断材料数', 'count', '提前中止的材料数。中止前已确认的项目按其实际观察计分。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'gestureimitation',
      unit,
      'descriptive',
      primary.includes(key) ? 'primary' : 'secondary',
      {
        description,
      },
    ),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '无可判定项目', '没有符合本程序的现场观察。'],
    ['excluded', '存在无效材料', '未能观察的项目与中断材料均单列。'],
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
      '本档登记 ' + totalTrials + ' 份正式材料。',
      '按动作类别看两位观察者均确认的正确特征，同时查看分歧数。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 10]),
  standard: profile('standard', 2, [4, 20]),
  research: profile('research', 3, [6, 30]),
}
