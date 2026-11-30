import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
export const primary = ['speakerIntrusionRate', 'ruleIntrusionRate']
export const rows: [string, string, 'count' | 'ratio', string][] = [
  ['speakerIntrusionRate', '同伴指令诱项误选率', 'ratio', '冲突题选到背板中极端大小同类物品的比例。'],
  ['speakerIntrusions', '同伴指令诱项误选数', 'count', '冲突题选中仅自己可见或规则排除的同类物品。'],
  ['speakerConflicts', '同伴指令冲突机会数', 'count', '背板格含更符合全局大小要求的同类物品的实际机会数。'],
  ['speakerBaselineCount', '同伴指令无冲突机会数', 'count', '指令目标和全局最合适目标相同的机会。'],
  ['speakerBaselineCorrect', '同伴指令无冲突答对数', 'count', '无冲突机会中正确所指的选择。'],
  ['speakerConflictCorrect', '同伴指令冲突答对数', 'count', '冲突机会中正确所指的选择。'],
  ['ruleIntrusionRate', '非社会规则诱项误选率', 'ratio', '冲突题选到背板中极端大小同类物品的比例。'],
  ['ruleIntrusions', '非社会规则诱项误选数', 'count', '冲突题选中仅自己可见或规则排除的同类物品。'],
  ['ruleConflicts', '非社会规则冲突机会数', 'count', '背板格含更符合全局大小要求的同类物品的实际机会数。'],
  ['ruleBaselineCount', '非社会规则无冲突机会数', 'count', '指令目标和全局最合适目标相同的机会。'],
  ['ruleBaselineCorrect', '非社会规则无冲突答对数', 'count', '无冲突机会中正确所指的选择。'],
  ['ruleConflictCorrect', '非社会规则冲突答对数', 'count', '冲突机会中正确所指的选择。'],
  ['validBlocks', '有效区组', 'count', '完整且未中断的正式区组。'],
  ['excludedBlocks', '排除区组', 'count', '中断或时序不合格的正式区组。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  rows.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'referentialcommunication',
      unit,
      'descriptive',
      primary.includes(key) ? 'primary' : 'secondary',
      { description },
    ),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noValid', '没有有效材料', '本次没有可解释的完整正式记录。'],
    ['excluded', '存在无效材料', '失焦或材料时序异常时排除整个区组。'],
    ['sparse', '有效机会不足', '有指标缺少规定的机会数，请结合分母阅读。'],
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
        '个正式区组。' +
        '先核对两个条件各有多少有效冲突机会，再看选中仅自己可见物品的次数及无冲突题的正确数。',
    ],
  }
}
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: profile('experience', 1, [2, 5]),
  standard: profile('standard', 2, [4, 8]),
  research: profile('research', 3, [5, 11]),
}
