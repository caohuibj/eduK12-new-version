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
    estimatedMinutes: [3, 5],
    configPatch: { totalTrials: 25 },
    reportCaveats: ['意图阶段含4次目标机会。'],
  },
  standard: {
    profile: 'standard',
    estimatedMinutes: [5, 8],
    configPatch: { totalTrials: 49 },
    reportCaveats: ['意图阶段含8次目标机会。'],
  },
  research: {
    profile: 'research',
    estimatedMinutes: [7, 11],
    configPatch: { totalTrials: 73 },
    reportCaveats: ['意图阶段含12次目标机会。'],
  },
}
export const indicators: [string, string, 'ratio' | 'count' | 'ms', string][] = [
  ['hitRate', '意图命中率', 'ratio', '在有效目标卡中，按了特别键的比例。跳过目标卡也计入分母。'],
  ['falseAlarmRate', '非目标误按率', 'ratio', '在有效非目标卡中，误按特别键的比例。'],
  ['costMs', '普通分类耗时变化', 'ms', '意图阶段与基线阶段正确普通分类的中位耗时之差。正值代表后来更慢。'],
  ['hits', '正确执行意图次数', 'count', '目标出现时按了特别键的次数。'],
  ['targets', '有效目标机会', 'count', '意图阶段出现目标徽记且未被中断的卡数。'],
  ['falseAlarms', '误按特别键次数', 'count', '意图阶段在非目标卡上使用特别键的次数。'],
  ['nontargets', '有效非目标机会', 'count', '意图阶段出现其他徽记且未被中断的卡数。'],
  [
    'baselineCorrect',
    '基线可用分类数',
    'count',
    '基线阶段普通分类正确、与目标徽记不同、用时至少150毫秒的卡数。',
  ],
  [
    'ongoingCorrect',
    '意图阶段可用分类数',
    'count',
    '意图阶段普通分类正确、与目标徽记不同、用时至少150毫秒的卡数。',
  ],
  ['remembered', '结束时认出完整规则', 'count', '回顾时徽记与行动均选对得1，两者未同时选对得0，中断时留空。'],
  ['retentionMs', '间隔活动时长', 'ms', '从开始单双数活动至返回卡片分类之间的实际毫秒数。'],
  ['fillerCorrect', '间隔题答对数', 'count', '四道单双数题答对的数量，仅用来说明间隔活动完成情况。'],
  ['interruptions', '中断卡数', 'count', '正式卡片作答中失焦或切屏而被排除的次数。'],
]
export const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(
  indicators.map(([key, label, unit, description]) => [
    key,
    metric(
      key,
      label,
      'prospective_memory',
      unit,
      'descriptive',
      ['hitRate', 'falseAlarmRate'].includes(key) ? 'primary' : 'secondary',
      { description },
    ),
  ]),
)
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noUsable', '无可解释卡片作答', '意图阶段没有任何未中断的分类或特别行动。'],
    ['sparseTargets', '有效目标机会少', '留下的有效目标少于三次，比例容易随单次作答改变。'],
    ['interrupted', '测验中有中断', '卡片、间隔活动或结束回顾期间失焦或切屏。'],
    [
      'retentionInterrupted',
      '间隔活动中断',
      '意图保持条件发生变化，本次不估计命中率、误按率与普通分类耗时变化。',
    ],
    ['costUnavailable', '分类耗时不可比较', '两阶段各需至少四次有效普通分类、输入方式一致且间隔没有中断。'],
    [
      'instructionNotConfirmed',
      '结束时未确认完整意图',
      '回顾时未同时认出目标徽记和规定行动，或回顾时发生中断。',
    ],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
