import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['alertingBenefitMs', 'warnedOmissions', 'unwarnedOmissions']
export const rows: [string, string, 'count' | 'ms' | 'ratio', string][] = [
  [
    'alertingBenefitMs',
    '匹配条件预警时间差',
    'ms',
    '同一方向和时距条件先算无预警减有预警的正确反应中位数差，再取配对条件中位数；正值为有预警时较快。',
  ],
  [
    'matchedCells',
    '可配对条件数',
    'count',
    '方向、预等待和提示后间隔完全一致，且有无提示均有正确反应的条件数，最多12个。',
  ],
  ['answeredCount', '合格作答数', 'count', '按时实际作答并通过呈现与抢答检查的题数。'],
  ['errorCount', '选择错误次数', 'count', '合格作答中选择了错误按键的次数。'],
  ['omissionCount', '漏答次数', 'count', '在正常呈现且未抢答的试次中，目标消失仍未选择。'],
  ['prematureCount', '提前作答题数', 'count', '目标出现前有按键，或反应时间短于150毫秒，整题排除。'],
  ['interruptedCount', '中断题数', 'count', '切换窗口、屏幕变化或事件时钟无效时排除当前题。'],
  ['timingExcluded', '呈现时间异常题数', 'count', '实际阶段时间超出协议容差的题数。'],
  ['warnedMedianMs', '有预警正确反应中位时', 'ms', '本条件内合格正确反应的中位用时。'],
  ['warnedOmissions', '有预警漏答数', 'count', '本条件正常呈现且未提前按键的题中未作答的次数。'],
  ['warnedErrors', '有预警错向数', 'count', '本条件有效作答中按错方向的次数。'],
  ['warnedAnswered', '有预警合格作答数', 'count', '本条件按时作答且未被排除的次数。'],
  ['unwarnedMedianMs', '无预警正确反应中位时', 'ms', '本条件内合格正确反应的中位用时。'],
  ['unwarnedOmissions', '无预警漏答数', 'count', '本条件正常呈现且未提前按键的题中未作答的次数。'],
  ['unwarnedErrors', '无预警错向数', 'count', '本条件有效作答中按错方向的次数。'],
  ['unwarnedAnswered', '无预警合格作答数', 'count', '本条件按时作答且未被排除的次数。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'phasic_alerting', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noUsableResponses', '没有合格作答', '缺少可作行为解释的实际选择。'],
    ['hasOmissions', '有漏答', '请与各条件的漏答数一起阅读。'],
    ['hasExclusions', '有排除的试次', '提前反应、中断和异常呈现分别计数。'],
    ['mixedInput', '输入方式有变化', '参与计时的正确反应使用了不同输入方式，预警差值暂不估计。'],
    ['lowAccuracy', '正确率偏低', '合格作答不足或正确率没有超过二选一机会水平，预警差值暂不估计。'],
    ['insufficientPairs', '可配对条件不足', '少于六个匹配条件同时有正确反应，预警差值暂不估计。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: {
    profile: 'experience',
    estimatedMinutes: [3, 5],
    configPatch: { totalTrials: 24 },
    reportCaveats: ['本档共24题，请结合匹配条件数阅读时间差。'],
  },
  standard: {
    profile: 'standard',
    estimatedMinutes: [5, 8],
    configPatch: { totalTrials: 48 },
    reportCaveats: ['本档共48题，请结合匹配条件数阅读时间差。'],
  },
  research: {
    profile: 'research',
    estimatedMinutes: [9, 13],
    configPatch: { totalTrials: 96 },
    reportCaveats: ['本档共96题，请结合匹配条件数阅读时间差。'],
  },
}
