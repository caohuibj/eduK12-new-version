import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['elapsedMs', 'correctlyNamedPerSecond', 'errors']
export const rows: [string, string, 'count' | 'ratio' | 'score' | 'ms', string][] = [
  ['elapsedMs', '有效页总命名时间', 'ms', '有效页从显示图版到末项说完由主试点结束的毫秒总和。'],
  ['correctlyNamedPerSecond', '每秒最终正确命名', 'score', '有效页中的首次正确及自纠数除以有效页总秒数。'],
  ['errors', '命名错误', 'count', '主试明确记录为错的格数。'],
  ['omitted', '遗漏', 'count', '未命名的图格数。'],
  ['firstCorrect', '首次正确', 'count', '首次说出可接受名称的格数。'],
  ['selfCorrected', '自我纠正', 'count', '学生主动纠正至可接受名称的格数。'],
  ['validSheets', '有效图版数', 'count', '完整且全部可判定的图版。'],
  ['interrupted', '中断图版数', 'count', '施测中断的图版。'],
  ['uncertain', '核对不清图版数', 'count', '至少一格无法可靠判断，整页单列。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'rapidnaming', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '失焦、中断或逐格无法可靠判定时排除整页。'],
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
      '本档共' +
        totalTrials +
        '份正式图版。' +
        '先核对有效页、自纠和错误，再参考完整页的总时间和每秒最终正确命名数。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 5]),
  standard: profile('standard', 2, [4, 8]),
  research: profile('research', 3, [5, 10]),
}
