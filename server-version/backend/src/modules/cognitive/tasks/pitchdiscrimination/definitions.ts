import type {
  CognitiveProfile,
  CognitiveProfileDefinition,
  MetricDefinition,
  QualityDefinition,
} from '../../cognitive.types'
import { metric } from '../../task-primitives'
import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'

export const primary = ['fineAccuracy', 'middleAccuracy', 'wideAccuracy']
export const profiles: Record<CognitiveProfile, CognitiveProfileDefinition> = {
  experience: {
    profile: 'experience',
    estimatedMinutes: [3, 5],
    configPatch: {
      totalTrials: 12,
    },
    reportCaveats: ['每种条件4题，每个比率须结合实际题数阅读。'],
  },
  standard: {
    profile: 'standard',
    estimatedMinutes: [5, 8],
    configPatch: {
      totalTrials: 24,
    },
    reportCaveats: ['每种条件8题，每个比率须结合实际题数阅读。'],
  },
  research: {
    profile: 'research',
    estimatedMinutes: [7, 11],
    configPatch: {
      totalTrials: 36,
    },
    reportCaveats: ['每种条件12题，每个比率须结合实际题数阅读。'],
  },
}
const measures = [
  ['scheduledTrials', '正式题数', '固定的全部正式题数，不含试听和练习。', 'count'],
  ['answeredTrials', '有效选择数', '两声播放完成、未中断且选择了一个判断的题数。', 'count'],
  ['unsureTrials', '听清但分不清', '听完两声后，表示听到但无法判断的题数。', 'count'],
  ['inaudibleTrials', '自报没听清', '设备已完成播放，作答者表示未听清的题数，从相应条件排除。', 'count'],
  ['interruptedTrials', '中断题数', '播放开始后发生切屏、失焦或音频中断的题数，从相应条件排除。', 'count'],
  ['playbackFailures', '设备播放失败', '播放未能完成、且未记录为中断的题数，从相应条件排除。', 'count'],
  ['fineValid', '2%频差有效题数', '2%频差下，实际听到两声的未中断题数，含听到但分不清。', 'count'],
  ['fineAnswered', '2%频差明确判断数', '2%频差下，实际选择哪一声更高的有效题数。', 'count'],
  ['fineCorrect', '2%频差答对数', '2%频差下，明确判断中选择了较高音的题数。', 'count'],
  [
    'fineAccuracy',
    '2%频差正确率',
    '2%频差下，答对数除以实际听到的有效题数。听到了但分不清留在分母，整个条件没有明确选择则不出比率。',
    'ratio',
  ],
  ['middleValid', '5%频差有效题数', '5%频差下，实际听到两声的未中断题数，含听到但分不清。', 'count'],
  ['middleAnswered', '5%频差明确判断数', '5%频差下，实际选择哪一声更高的有效题数。', 'count'],
  ['middleCorrect', '5%频差答对数', '5%频差下，明确判断中选择了较高音的题数。', 'count'],
  [
    'middleAccuracy',
    '5%频差正确率',
    '5%频差下，答对数除以实际听到的有效题数。听到了但分不清留在分母，整个条件没有明确选择则不出比率。',
    'ratio',
  ],
  ['wideValid', '12%频差有效题数', '12%频差下，实际听到两声的未中断题数，含听到但分不清。', 'count'],
  ['wideAnswered', '12%频差明确判断数', '12%频差下，实际选择哪一声更高的有效题数。', 'count'],
  ['wideCorrect', '12%频差答对数', '12%频差下，明确判断中选择了较高音的题数。', 'count'],
  [
    'wideAccuracy',
    '12%频差正确率',
    '12%频差下，答对数除以实际听到的有效题数。听到了但分不清留在分母，整个条件没有明确选择则不出比率。',
    'ratio',
  ],
] as const
export const metricDefinitions: Record<string, MetricDefinition> = {}
export const displayMetrics: CognitiveParticipantPresentationV1['metrics'] = {}
for (const [key, label, explanation, unit] of measures) {
  metricDefinitions[key] = metric(
    key,
    label,
    'auditory_discrimination',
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
    ['fineSparse', '2%频差的选择较少', '明确判断数不足该条件计划题数的一半。'],
    ['middleSparse', '5%频差的选择较少', '明确判断数不足该条件计划题数的一半。'],
    ['wideSparse', '12%频差的选择较少', '明确判断数不足该条件计划题数的一半。'],
  ].map(([key, label, description]) => [key, { key, label, description }]),
)
