import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '图片来源记忆',
  question = '认出了图片，还记得它来自哪里吗？',
  construct = '将物品旧新再认与已认出旧图的来源识别分别计分。',
  disclaimer =
    '熟悉度、先做过相同图库的其他任务和正确认出旧图的数量会影响结果。适用于能看清线图并理解册名的学生。',
  nextStep = '同时看旧图命中、新图误认及可判断来源的旧图数。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '个区组。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'picturesource',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title,
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: {
      experience: profile('体验版', 1),
      standard: profile('标准版', 2),
      research: profile('科研版', 3),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction: '记住每幅物品图和它所属的山册或海册。测试时先选是否见过；选见过后再选图册。',
      summary: {
        template: '本次有效区组 {validBlocks} 个，旧图机会数 {oldItems}，新图机会数 {newItems}。',
        metricKeys: ['validBlocks', 'oldItems', 'newItems'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noValid'],
      metricGates: {},
      nextStep,
      popular: {
        conceptTitle: question,
        concept: construct,
        takeaway: nextStep,
        exampleTitle: '作答示例',
        example: '有时认得物品，却想不起册名。此时可以选「记不清」。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '记住每幅物品图和它所属的山册或海册。测试时先选是否见过；选见过后再选图册。',
          },
          { title: '实际作答', text: '有时认得物品，却想不起册名。此时可以选「记不清」。' },
          { title: '查看表现', text: nextStep },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct,
        procedure:
          '每组4张旧图各册2张，混入4张新图。来源位置随种子变化，新图误认单独统计。条件来源率的分母仅为正确认出的旧图，至少2张才显示。',
        interpretation: nextStep,
        confounders: [disclaimer, '切窗或定时呈现异常排除整个区组。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式区组数' },
          { key: 'stimulusSetVersion', label: '材料版本' },
        ],
      },
    },
  },
]
