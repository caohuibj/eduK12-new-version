import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['redPlanRate', 'bluePlanRate', 'regrips']
export const rows: [string, string, 'count' | 'ratio' | 'score', string][] = [
  ['redPlanRate', '红端入孔的预先适配率', 'ratio', '红端向下条件中，初始拇指朝蓝端的比例。'],
  ['bluePlanRate', '蓝端入孔的预先适配率', 'ratio', '蓝端向下条件中，初始拇指朝红端的比例。'],
  ['regrips', '中途换握次数', 'count', '施测中明确观察到中途换握的试次数。'],
  ['redN', '红端可判定次数', 'count', '仅统计本条件中明确定义并完成核对的观察机会。'],
  ['blueN', '蓝端可判定次数', 'count', '仅统计本条件中明确定义并完成核对的观察机会。'],
  ['insertions', '指定端插入成功数', 'count', '最终成功将指定颜色端插入底座的次数。'],
  ['validItems', '可判定项目数', 'count', '完整观察且按本版本规则可判定的项目数。'],
  ['unavailable', '未能观察的项目数', 'count', '明确标为未能施测或无法核实的项目数；不计入正确率。'],
  ['interrupted', '中断材料数', 'count', '提前中止的材料数。中止前已确认的项目按其实际观察计分。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'endstategrip', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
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
      '按目标端查看预先适配握法、换握及插入成功的机会。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 10]),
  standard: profile('standard', 2, [4, 20]),
  research: profile('research', 3, [6, 30]),
}
