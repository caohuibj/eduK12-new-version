import type { CognitiveProfile, CognitiveProfileDefinition, MetricDefinition, QualityDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'
import { structures, type Structure } from './protocol'

export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: { profile: 'experience', estimatedMinutes: [4, 7], configPatch: { totalTrials: 10 }, reportCaveats: ['每种题型仅有2题，本档仅作初步观察。'] },
  standard: { profile: 'standard', estimatedMinutes: [6, 10], configPatch: { totalTrials: 20 }, reportCaveats: ['每种题型有4题。'] },
  research: { profile: 'research', estimatedMinutes: [8, 14], configPatch: { totalTrials: 30 }, reportCaveats: ['每种题型有6题，仍需结合题量解读。'] },
}
export const structureLabels: Record<Structure, string> = {
  sameDenominator: '同分母', sameNumerator: '同分子', congruent: '分量大小线索一致', incongruent: '分量大小线索冲突', equivalent: '等值',
}
type MetricRow = [key: string, label: string, unit: 'count' | 'ratio']
const rows: MetricRow[] = [
  ['magnitudeAccuracy', '不等值分数比较正确率', 'ratio'], ['equivalenceAccuracy', '等值分数识别正确率', 'ratio'],
  ['validTrials', '未中断题数', 'count'], ['answeredTrials', '有效作答题数', 'count'], ['correctTrials', '答对题数', 'count'],
  ['plannedTrials', '正式题数', 'count'], ['skippedTrials', '未中断题中的跳过数', 'count'], ['interruptedTrials', '中断题数', 'count'],
  ['magnitudeValid', '不等值题未中断数', 'count'], ['magnitudeAnswered', '不等值题作答数', 'count'], ['magnitudeCorrect', '不等值题答对数', 'count'],
]
for (const key of structures) {
  const name = structureLabels[key]
  rows.push([key + 'Valid', name + '题未中断数', 'count'], [key + 'Answered', name + '题作答数', 'count'], [key + 'Correct', name + '题答对数', 'count'])
  if (key !== 'equivalent') rows.push([key + 'Accuracy', name + '题正确率', 'ratio'])
}
const primaries = new Set(['magnitudeAccuracy', 'equivalenceAccuracy'])
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(rows.map(([key, label, unit]) =>
  [key, metric(key, label, 'fraction_relations', unit, 'descriptive', primaries.has(key) ? 'primary' : 'secondary')]))
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries([
  ['noUsableResponses', '无可解释作答', '全部题目都中断或未选择答案。'],
  ['hasSkips', '存在跳过', '未中断题中，跳过的题目计入该题型的分母。'],
  ['hasInterruptions', '存在中断', '发生切窗或失焦的题目从对应分子和分母同时排除。'],
  ['incompleteCoverage', '部分题型无作答', '至少一种题型没有可用的实际选择，该题型正确率不予估计。'],
].map(([key, label, description]) => [key, { key, label, description }]))
