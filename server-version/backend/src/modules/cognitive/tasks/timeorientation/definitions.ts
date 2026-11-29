import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['independent', 'cued', 'dateErrorDays']
export const rows: [string, string, 'count' | 'ratio' | 'score', string][] = [
  ['independent', '独立正确项目数', 'count', '第一次无提示作答即与已核实参照一致的项目数。'],
  ['cued', '经提示正确项目数', 'count', '先未独立答对，经一般线索或备选项答对的项目数。'],
  [
    'dateErrorDays',
    '无提示日期绝对偏差（天）',
    'score',
    '首次报告的日期与主试核实的施测地日期相差的绝对天数。无法给出日期时留空。',
  ],
  ['generalCue', '一般线索后正确', 'count', '第一次无提示未答对，经一般线索后答对的项目数。'],
  ['choiceCue', '备选提示后正确', 'count', '直到给出备选项后方答对的项目数。'],
  ['validItems', '可判定项目数', 'count', '完整观察且按本版本规则可判定的项目数。'],
  ['unavailable', '未能观察的项目数', 'count', '明确标为未能施测或无法核实的项目数；不计入正确率。'],
  ['interrupted', '中断材料数', 'count', '提前中止的材料数。中止前已确认的项目按其实际观察计分。'],
  [
    'firstCueLevel',
    '日期提示等级',
    'score',
    '0 表示独立正确，1 表示一般线索后正确，2 表示备选项后正确，3 表示仍未答对。无法观察时留空。',
  ],
  [
    'secondCueLevel',
    '星期提示等级',
    'score',
    '0 表示独立正确，1 表示一般线索后正确，2 表示备选项后正确，3 表示仍未答对。无法观察时留空。',
  ],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'timeorientation',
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
      '区分独立正确与提示后正确，结合该次日期偏差和有效机会。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 10]),
  standard: profile('standard', 1, [2, 10]),
  research: profile('research', 1, [2, 10]),
}
