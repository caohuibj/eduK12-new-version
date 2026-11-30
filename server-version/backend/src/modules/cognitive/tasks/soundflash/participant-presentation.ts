import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    { label, ...(unit === 'score' ? { displayUnit: '个百分点' } : { valueUnit: unit }), explanation },
  ]),
)
const title = '声诱发闪光整合',
  question = '声音数量会改变闪光数量报告吗？',
  construct = '在声音与闪光一致、冲突及单通道条件下比较闪光数量报告。',
  disclaimer =
    '浏览器记录的软件时间不等于物理声光起点，各条件机会数少。实体扬声器及显示器时差、听视敏度和年龄均会影响结果。',
  nextStep = '先看单通道条件及各分母，再读冲突相对于一致条件的百分点差。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '个正式区组。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'soundflash',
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
      introduction: '注视中央，报告附近的小圆点闪了零、一次还是两次。',
      summary: {
        template: '本次有 {timingExcluded} 题时序不合格，{unanswered} 题未作判断。',
        metricKeys: ['timingExcluded', 'unanswered'],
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
        example: '听到两声但看见一次闪光时，选择一次。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '注视中央，报告附近的小圆点闪了零、一次还是两次。',
          },
          { title: '实际作答', text: '听到两声但看见一次闪光时，选择一次。' },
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
          '每组八种条件各两次，记录声调度时间、实际显示帧回调和作答。相邻双刺激间隔为 83 毫秒，试次间留有间隔。',
        interpretation: nextStep,
        confounders: [disclaimer, '单题显示偏移或呈现时长超出容差时排除该题，切窗中断整组。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式材料数' },
          { key: 'stimulusSetVersion', label: '材料版本' },
        ],
      },
    },
  },
]
