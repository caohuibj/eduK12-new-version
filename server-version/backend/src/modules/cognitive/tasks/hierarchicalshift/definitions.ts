import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: {
    profile: 'experience',
    estimatedMinutes: [2, 4],
    configPatch: { totalTrials: 17 },
    reportCaveats: ['1组，每种层级转换有4次机会，条件不齐时不估计差值。'],
  },
  standard: {
    profile: 'standard',
    estimatedMinutes: [3, 6],
    configPatch: { totalTrials: 34 },
    reportCaveats: ['2组，组首单独引入。'],
  },
  research: {
    profile: 'research',
    estimatedMinutes: [4, 8],
    configPatch: { totalTrials: 51 },
    reportCaveats: ['3组，疲劳与设备差异可能改变用时。'],
  },
}
type Indicator = [string, string, 'ratio' | 'count' | 'ms', string]
export const indicators: Indicator[] = [
  [
    'toGlobalCostMs',
    '转向整体的耗时差',
    'ms',
    '转向整体与连续判断整体的正确反应时差。按键重复及改变分别求中位数差，再等权平均。',
  ],
  [
    'toLocalCostMs',
    '转向局部的耗时差',
    'ms',
    '转向局部与连续判断局部的正确反应时差。按键重复及改变分别求中位数差，再等权平均。',
  ],
  [
    'priorExcluded',
    '前一题未正确而无法比较的题数',
    'count',
    '前一题未有效答对时，当前题不能反映从已完成的层级转移。',
  ],
  ['interruptions', '中断题数', 'count', '失焦、切屏或显示位置变动的题数，包含各组首题。'],
  ['early', '过早反应题数', 'count', '刺激出现前按键，或刺激出现后不足150毫秒即作答的题数。'],
  ['timingFailures', '时序偏离题数', 'count', '规则提示、提示到刺激的空档或未答响应窗偏离协议的题数。'],
  ['omissions', '有效时窗内的未答数', 'count', '未中断且时序合格的完整作答窗内未作选择的次数，包含组首题。'],
]
for (const [prefix, label] of [
  ['globalRepeat', '连续看整体'],
  ['globalSwitch', '转向整体'],
  ['localRepeat', '连续看局部'],
  ['localSwitch', '转向局部'],
]) {
  indicators.push(
    [
      prefix + 'Accuracy',
      label + '正确率',
      'ratio',
      '正确数除以本条件可比较的题数。漏答保留在分母，整组条件全未答时留空。',
    ],
    [prefix + 'Valid', label + '可比较题数', 'count', '前题有效答对，当前题无中断、过早或时序偏离的机会数。'],
    [prefix + 'Correct', label + '正确数', 'count', '该条件中有效答对的题数。'],
  )
}
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  indicators.map(([k, l, u, d]) => [
    k,
    metric(k, l, 'attention_alternation', u, 'descriptive', k.endsWith('CostMs') ? 'primary' : 'secondary', {
      description: d,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noUsable', '没有可解释的转换作答', '四种转换条件均无可解释的实际选择。'],
    [
      'globalCostMissing',
      '整体方向用时差不可估计',
      '每个按键层的转换和重复各需两次正确反应，并须使用同一输入方式。',
    ],
    ['localCostMissing', '局部方向用时差不可估计', '局部方向的用时未达到按键分层、次数或同类输入要求。'],
    ['interrupted', '存在中断', '中断试次及紧随其后的比较不进入条件结果。'],
    ['previousUnavailable', '部分前题未正确', '上题的层级加工未得到正确反应证实，不能用来建立转换对照。'],
    ['timingLimited', '存在过早反应或时序偏离', '相应试次不能估计层级转换。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
