import type { CognitiveProfile, CognitiveProfileDefinition, MetricDefinition, QualityDefinition } from '../../cognitive.types'
import { metric } from '../../task-primitives'

export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: { profile: 'experience', estimatedMinutes: [3,5], configPatch:{ totalTrials:16 }, reportCaveats:['每个方向8题。样本较少，先看答对题数。'] },
  standard: { profile: 'standard', estimatedMinutes: [5,8], configPatch:{ totalTrials:32 }, reportCaveats:['每个方向16题，各数量在同一方向出现两次。'] },
  research: { profile: 'research', estimatedMinutes: [7,11], configPatch:{ totalTrials:48 }, reportCaveats:['每个方向24题，各数量在同一方向出现三次。'] },
}
export const metricDefinitions: Record<string,MetricDefinition> = {}
for (const [key, label] of [['numberToDots','数字选点阵'], ['dotsToNumber','点阵选数字']]) {
  for (const [suffix, text, unit] of [
    ['Accuracy','正确率','ratio'], ['Correct','答对数','count'], ['Valid','有效题数','count'], ['Answered','已答题数','count'],
  ] as const) {
    const k = key + suffix
    metricDefinitions[k] = metric(k, label + text, 'symbol_quantity_mapping', unit, 'descriptive', suffix === 'Accuracy' ? 'primary' : 'secondary')
  }
}
for (const [key, label] of [['scheduledTrials','正式题数'],['interruptedTrials','中断题数'],['skippedTrials','主动跳过题数']]) {
  metricDefinitions[key] = metric(key, label, 'symbol_quantity_mapping', 'count', 'descriptive', 'secondary')
}
export const qualityDefinitions: Record<string,QualityDefinition> = Object.fromEntries([
  ['noUsableAnswers','没有有效选择','本次没有留下任何未中断的数字或点阵选择。'],
  ['interruption','存在中断','切屏或失焦的题目从对应方向的分子、分母排除。'],
  ['skipped','存在跳过','未中断题目中选择暂时不会的题计入分母，单方向全部跳过时不估计正确率。'],
  ['sparseNumberToDots','数字选点阵样本少','这一方向实际作答不足计划数的一半，需结合样本数阅读。'],
  ['sparseDotsToNumber','点阵选数字样本少','这一方向实际作答不足计划数的一半，需结合样本数阅读。'],
].map(([key,label,description]) => [key,{key,label,description}]))
