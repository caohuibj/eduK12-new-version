import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['factCorrect', 'goalCorrect', 'causeCorrect']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['validStories', '有效故事数', 'count', '完整播放且作答记录齐备的正式故事。'],
  ['excludedStories', '播放中断的故事数', 'count', '中断的整篇单列，部分反应不进入题型分母。'],
  ['factCorrect', '明示信息答对数', 'count', '该类有效题中所选与故事答案一致的题数。'],
  ['factPresented', '明示信息有效题数', 'count', '完整故事中呈现的此类问题数。'],
  ['factAnswered', '明示信息已答数', 'count', '实际选择了某个选项的题数。'],
  ['factOmitted', '明示信息主动跳过数', 'count', '完成播放后明确选择跳过的题数。'],
  ['goalCorrect', '角色目标答对数', 'count', '该类有效题中所选与故事答案一致的题数。'],
  ['goalPresented', '角色目标有效题数', 'count', '完整故事中呈现的此类问题数。'],
  ['goalAnswered', '角色目标已答数', 'count', '实际选择了某个选项的题数。'],
  ['goalOmitted', '角色目标主动跳过数', 'count', '完成播放后明确选择跳过的题数。'],
  ['causeCorrect', '因果推断答对数', 'count', '该类有效题中所选与故事答案一致的题数。'],
  ['causePresented', '因果推断有效题数', 'count', '完整故事中呈现的此类问题数。'],
  ['causeAnswered', '因果推断已答数', 'count', '实际选择了某个选项的题数。'],
  ['causeOmitted', '因果推断主动跳过数', 'count', '完成播放后明确选择跳过的题数。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(key, label, 'mandarinstory', unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
      description,
    }),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '设备播放中断影响整篇可用性。'],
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
        '篇正式故事。' +
        '先看听完整的故事数，再在各自的有效题数内读明示信息、角色目标和因果推断答对数。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 2, [3, 8]),
  standard: profile('standard', 2, [3, 8]),
  research: profile('research', 2, [3, 8]),
}
