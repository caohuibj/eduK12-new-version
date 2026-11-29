import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'

export const primary = [
  'baselineAccuracy',
  'shortDelayHitRate',
  'shortDelayFalseAlarmRate',
  'longDelayHitRate',
  'longDelayFalseAlarmRate',
]
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: {
    profile: 'experience',
    estimatedMinutes: [5, 8],
    configPatch: {
      totalTrials: 24,
    },
    reportCaveats: ['每种条件8题，每个比率须结合实际题数阅读。'],
  },
  standard: {
    profile: 'standard',
    estimatedMinutes: [8, 13],
    configPatch: {
      totalTrials: 48,
    },
    reportCaveats: ['每种条件16题，每个比率须结合实际题数阅读。'],
  },
  research: {
    profile: 'research',
    estimatedMinutes: [13, 19],
    configPatch: {
      totalTrials: 72,
    },
    reportCaveats: ['每种条件24题，每个比率须结合实际题数阅读。'],
  },
}
const measures = [
  ['scheduledTrials', '正式题数', '固定的全部正式题数，不含试听和练习。', 'count'],
  ['answeredTrials', '有效选择数', '两声播放完成、未中断且选择了一个判断的题数。', 'count'],
  ['unsureTrials', '听清但分不清', '听完两声后，表示听到但无法判断的题数。', 'count'],
  ['inaudibleTrials', '自报没听清', '设备已完成播放，作答者表示未听清的题数，从相应条件排除。', 'count'],
  ['interruptedTrials', '中断题数', '播放开始后发生切屏、失焦或音频中断的题数，从相应条件排除。', 'count'],
  ['playbackFailures', '设备播放失败', '播放未能完成、且未记录为中断的题数，从相应条件排除。', 'count'],
  ['baselineAccuracy', '短间隔辨听正确率', '250毫秒条件下，正确判断同异的题数除以该条件全部有效选择数。', 'ratio'],
  ['immediateSame', '250毫秒基线同音判断数', '250毫秒基线下，实际相同且完成同异选择的题数。', 'count'],
  ['immediateDifferent', '250毫秒基线异音判断数', '250毫秒基线下，实际不同且完成同异选择的题数。', 'count'],
  ['immediateHits', '250毫秒基线命中数', '250毫秒基线下，两声音高不同，且选择了不同的题数。', 'count'],
  ['immediateFalseAlarms', '250毫秒基线虚报数', '250毫秒基线下，两声音高相同，却选择了不同的题数。', 'count'],
  ['immediateHitRate', '250毫秒基线命中率', '250毫秒基线下，命中数除以异音判断数，要结合这个分母阅读。', 'ratio'],
  [
    'immediateFalseAlarmRate',
    '250毫秒基线虚报率',
    '250毫秒基线下，虚报数除以同音判断数，要结合这个分母阅读。',
    'ratio',
  ],
  ['shortDelaySame', '1.5秒延迟同音判断数', '1.5秒延迟下，实际相同且完成同异选择的题数。', 'count'],
  ['shortDelayDifferent', '1.5秒延迟异音判断数', '1.5秒延迟下，实际不同且完成同异选择的题数。', 'count'],
  ['shortDelayHits', '1.5秒延迟命中数', '1.5秒延迟下，两声音高不同，且选择了不同的题数。', 'count'],
  ['shortDelayFalseAlarms', '1.5秒延迟虚报数', '1.5秒延迟下，两声音高相同，却选择了不同的题数。', 'count'],
  ['shortDelayHitRate', '1.5秒延迟命中率', '1.5秒延迟下，命中数除以异音判断数，要结合这个分母阅读。', 'ratio'],
  ['shortDelayFalseAlarmRate', '1.5秒延迟虚报率', '1.5秒延迟下，虚报数除以同音判断数，要结合这个分母阅读。', 'ratio'],
  ['longDelaySame', '4秒延迟同音判断数', '4秒延迟下，实际相同且完成同异选择的题数。', 'count'],
  ['longDelayDifferent', '4秒延迟异音判断数', '4秒延迟下，实际不同且完成同异选择的题数。', 'count'],
  ['longDelayHits', '4秒延迟命中数', '4秒延迟下，两声音高不同，且选择了不同的题数。', 'count'],
  ['longDelayFalseAlarms', '4秒延迟虚报数', '4秒延迟下，两声音高相同，却选择了不同的题数。', 'count'],
  ['longDelayHitRate', '4秒延迟命中率', '4秒延迟下，命中数除以异音判断数，要结合这个分母阅读。', 'ratio'],
  ['longDelayFalseAlarmRate', '4秒延迟虚报率', '4秒延迟下，虚报数除以同音判断数，要结合这个分母阅读。', 'ratio'],
] as const
export const metricDefinitions: Record<string, MetricDefinition> = {}
export const displayMetrics: CognitiveParticipantPresentationV1['metrics'] = {}
for (const [key, label, explanation, unit] of measures) {
  metricDefinitions[key] = metric(
    key,
    label,
    'nonverbal_auditory_retention',
    unit,
    'descriptive',
    primary.includes(key) ? 'primary' : 'secondary',
  )
  displayMetrics[key] = { label, explanation, valueUnit: unit }
}
export const qualityDefinitions: Record<string, QualityDefinition> = Object.fromEntries(
  [
    ['noUsableAnswers', '没有有效选择', '没有留下任何已完整播放且未受中断的明确选择。'],
    ['interruption', '听音期间中断', '中断试次从计分中排除。'],
    ['playbackProblem', '设备播放失败', '有些题的声音未能完整播放。'],
    ['reportedInaudible', '有声音没听清', '自报没听清的题不参与计算。'],
    ['uncertain', '有题无法判断', '请结合听到了但分不清的次数看各条件结果。'],
    [
      'baselineLimited',
      '短间隔辨听基线不足',
      '基线同音与异音样本数不足，或基线正确率低于75%。保留计数，暂缓延迟比率的解释。',
    ],
    ['immediateSparse', '250毫秒基线样本少', '至少一类有效判断未达本档分母门槛。该类率保留为空。'],
    ['shortDelaySparse', '1.5秒延迟样本少', '至少一类有效判断未达本档分母门槛。该类率保留为空。'],
    ['longDelaySparse', '4秒延迟样本少', '至少一类有效判断未达本档分母门槛。该类率保留为空。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
