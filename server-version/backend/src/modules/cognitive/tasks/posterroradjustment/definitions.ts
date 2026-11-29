import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['rtDifferenceMs', 'accuracyDifference']
export const rows: [string, string, 'count' | 'ms' | 'ratio', string][] = [
  [
    'rtDifferenceMs',
    '错后反应时差',
    'ms',
    '将正确的错后反应与匹配的对后正确反应相减，取配对差的中位数。正值表示错后较慢。',
  ],
  [
    'accuracyDifference',
    '错后正确率差',
    'ratio',
    '匹配组内，错后下一题正确率减对后下一题正确率，正值表示错后正确率较高。',
  ],
  [
    'answeredCount',
    '合格方向作答数',
    'count',
    '方向呈现符合时序、没有抢答或中断且在时限内给出方向选择的题数。',
  ],
  ['errorCount', '实际方向错误', 'count', '合格方向作答中，所选方向与冻结中心箭头相反的题数。'],
  ['omittedCount', '方向漏答', 'count', '方向呈现合格，作答时限内未给出选择。'],
  [
    'excludedCount',
    '技术或提前反应排除数',
    'count',
    '提前按键、短于150毫秒、中断或实际呈现时序超出容差的题数。',
  ],
  [
    'eligiblePostErrors',
    '可比较错后反应',
    'count',
    '错误后紧接的合格方向作答数，限同一组、同一输入方式及规定反应至刺激间隔。',
  ],
  ['accuracyPairs', '正确率配对数', 'count', '成功匹配用于正确率差的错后与对后反应对数。'],
  ['speedPairs', '反应时配对数', 'count', '两侧当前均正确的反应单独配对，用于反应时差。'],
  ['afterCorrectCount', '错后当前正确数', 'count', '正确率配对中，错后当前作答正确的次数。'],
  ['controlCorrectCount', '对后当前正确数', 'count', '正确率配对中，对后当前作答正确的次数。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'post_error_adjustment',
      unit,
      'descriptive',
      primary.includes(key) ? 'primary' : 'secondary',
      { description },
    ),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noUsableResponses', '没有合格作答', '未获得合格的方向选择。'],
    ['insufficientAccuracy', '正确率比较机会不足', '少于4个匹配对，正确率差暂不估计。'],
    ['insufficientSpeed', '反应时比较机会不足', '少于4个双方当前均正确的匹配对，反应时差暂不估计。'],
    ['hasLoss', '有遗漏或排除', '请查看漏答和排除数。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
function profile(
  name: CognitiveProfile,
  totalTrials: number,
  estimatedMinutes: [number, number],
): CognitiveProfileDefinition {
  return {
    profile: name,
    estimatedMinutes,
    configPatch: { totalTrials },
    reportCaveats: ['共' + totalTrials + '题。先看本次犯错数和可匹配对数，再一起阅读速度和正确率的变化。'],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 32, [2, 4]),
  standard: profile('standard', 96, [4, 6]),
  research: profile('research', 192, [7, 10]),
}
