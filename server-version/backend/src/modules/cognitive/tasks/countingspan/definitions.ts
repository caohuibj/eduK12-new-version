import type { CognitiveProfile, CognitiveProfileDefinition, MetricDefinition, QualityDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'

export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: { profile: 'experience', estimatedMinutes: [4, 6], configPatch: { totalTrials: 3 }, reportCaveats: ['3组共9屏，每个长度只出现一次。'] },
  standard: { profile: 'standard', estimatedMinutes: [6, 9], configPatch: { totalTrials: 6 }, reportCaveats: ['6组共18屏，每个长度重复两次。'] },
  research: { profile: 'research', estimatedMinutes: [9, 13], configPatch: { totalTrials: 9 }, reportCaveats: ['9组共27屏，每个长度重复三次。'] },
}
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries([
  ['countingAccuracy', '点数正确率', 'ratio', 'primary'],
  ['recallPositionAccuracy', '按序回忆位置得分率', 'ratio', 'primary'],
  ['ownCountRecallAccuracy', '本人所报数字的配对一致率', 'ratio', 'secondary'],
  ['countCorrect', '点对屏数', 'count', 'secondary'],
  ['recallCorrectPositions', '位置回忆正确数', 'count', 'secondary'],
  ['ownCountMatches', '与本人所报数字一致的位置数', 'count', 'secondary'],
  ['pairedAnswers', '两阶段均作答的位置数', 'count', 'secondary'],
  ['validSets', '有效组数', 'count', 'secondary'],
  ['scheduledSets', '正式组数', 'count', 'secondary'],
  ['validPositions', '有效组内总位置数', 'count', 'secondary'],
  ['countAnswered', '已作答的点数屏数', 'count', 'secondary'],
  ['recallAnswered', '已作答的回忆位置数', 'count', 'secondary'],
  ['countOmissions', '点数漏答屏数', 'count', 'secondary'],
  ['recallOmissions', '回忆漏答位置数', 'count', 'secondary'],
  ['interruptedSets', '中断组数', 'count', 'secondary'],
].map(([key, label, unit, role]) => [key, metric(key, label, 'complex_span',
  unit as 'count' | 'ratio', 'descriptive', role as 'primary' | 'secondary')]))
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries([
  ['noUsableData', '没有可解释作答', '有效组内的两个阶段均无数值作答。'],
  ['thinCoverage', '有效组数少', '仅余一组或没有有效组，本次描述需结合覆盖量。'],
  ['interruptedSets', '存在中断组', '切屏或失焦可能打断记忆保持，整组从两阶段分母排除。'],
  ['countOmissions', '有点数漏答', '有效组存在未报数的屏，其位置仍在点数和客观回忆分母中。'],
  ['recallOmissions', '有回忆漏答', '记不清的位置保留为空，后面数字不前移。'],
  ['lowCountingAccuracy', '点数准确性受限', '点数正确率低于本试测的80%过程提示线，需先了解点数熟练程度。'],
].map(([key, label, description]) => [key, { key, label, description }]))
