import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['positionRate', 'relationRate', 'exactModels']
export const rows: [string, string, 'count' | 'ratio' | 'score', string][] = [
  ['positionRate', '目标格层高匹配率', 'ratio', '所有有目标方块的格子中，实际层高和目标相同的比例。'],
  ['relationRate', '相邻连接重合率', 'ratio', '目标与实作共有的相邻方块连接数除以两者连接并集，包括上下连接。'],
  ['exactModels', '完全一致模型数', 'count', '九个格子的高度与目标全部对应的模型数。'],
  ['extraCubes', '多放方块数', 'count', '逐格累加实际层高超过目标高度的数量。'],
  ['missingCubes', '少放方块数', 'count', '逐格累加目标高度超过实际高度的数量。'],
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
      'modelconstruction',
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
      '分别查看目标位置匹配、相邻关系和整体结构完整性。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 10]),
  standard: profile('standard', 2, [4, 20]),
  research: profile('research', 3, [6, 30]),
}
