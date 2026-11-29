import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['leftSeconds', 'rightSeconds', 'drops']
export const rows: [string, string, 'count' | 'ratio' | 'score', string][] = [
  ['leftSeconds', '左手平均完成秒数', 'score', '该手完成全部九根插入与取回的秒表读数，以秒计算平均值。'],
  ['rightSeconds', '右手平均完成秒数', 'score', '该手完成全部九根插入与取回的秒表读数，以秒计算平均值。'],
  ['drops', '掉落总数', 'count', '完整左右手回合中实际登记的掉落次数之和。'],
  ['leftN', '左手完整回合', 'count', '仅统计本条件中明确定义并完成核对的观察机会。'],
  ['rightN', '右手完整回合', 'count', '仅统计本条件中明确定义并完成核对的观察机会。'],
  ['validItems', '可判定项目数', 'count', '完整观察且按本版本规则可判定的项目数。'],
  ['unavailable', '未能观察的项目数', 'count', '明确标为未能施测或无法核实的项目数；不计入正确率。'],
  ['interrupted', '中断材料数', 'count', '提前中止的材料数。中止前已确认的项目按其实际观察计分。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'nineholepeg', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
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
      '分别查看左右手完整回合的秒数、掉落数和优势手。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 10]),
  standard: profile('standard', 1, [2, 10]),
  research: profile('research', 1, [2, 10]),
}
