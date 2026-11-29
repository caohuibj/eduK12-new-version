import type { CognitiveProfile, CognitiveProfileDefinition, MetricDefinition, QualityDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'
import { comparisons, conditions, conditionNames } from './conditions'

export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: { profile: 'experience', estimatedMinutes: [5, 7], configPatch: { totalTrials: 48 }, reportCaveats: ['短程只有一轮完整条件组合，差值容易受少数反应影响。'] },
  standard: { profile: 'standard', estimatedMinutes: [8, 11], configPatch: { totalTrials: 96 }, reportCaveats: ['标准档每种提示、侧翼、位置和方向组合重复两次。'] },
  research: { profile: 'research', estimatedMinutes: [22, 27], configPatch: { totalTrials: 288 }, reportCaveats: ['三组各96次，组间可休息。疲劳及练习会影响比较。'] },
}
export const headline = 'orientingMeanRtDifferenceMs'
export const metricDefinitions: Record<string, MetricDefinition> = {}
for (const { key, label } of comparisons) {
  const k = key + 'MeanRtDifferenceMs'
  metricDefinitions[k] = metric(k, label, 'attention_networks', 'ms', 'signed', 'primary', { requiresQualityFlags: [key + 'Unavailable'] })
}
for (const key of conditions) {
  const name = conditionNames[key]
  for (const [suffix, label, unit] of [
    ['Accuracy', '正确率', 'ratio'], ['ValidCount', '有效试次数', 'count'],
    ['CorrectCount', '正确次数', 'count'], ['CorrectMeanRtMs', '正确反应平均用时', 'ms'],
  ] as const) {
    const k = key + suffix
    metricDefinitions[k] = metric(k, name + label, 'attention_networks', unit, 'descriptive', 'secondary')
  }
}
for (const [key, label, unit] of [
  ['accuracy', '总体正确率', 'ratio'], ['validTrials', '有效试次', 'count'], ['scheduledTrials', '正式试次', 'count'],
  ['omissions', '有效试次中的漏答', 'count'], ['prematureCount', '提前或过快反应试次', 'count'],
  ['interruptionCount', '中断试次', 'count'], ['timingDeviations', '呈现计时偏差试次', 'count'],
] as const) metricDefinitions[key] = metric(key, label, 'attention_networks', unit, 'descriptive', 'secondary')

export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries([
  ['noUsableTrials', '没有有效试次', '本次所有试次都存在计时、提前反应或中断问题。'],
  ['lowAccuracy', '正确率不足', '总体正确率未超过两选项随机作答水平，暂停解释时间差。'],
  ['mixedInput', '输入方式混用', '使用多种输入方式，本次反应时均值与差值暂停展示。'],
  ['excludedTrials', '部分试次已排除', '计时偏差、中断及提前或过快反应未纳入正确率和用时。'],
  ...comparisons.map(({ key, label }) => [key + 'Unavailable', label + '不可计算', label + '的条件记录或质量不足。']),
].map(([key, label, description]) => [key, { key, label, description }]))
