import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { rows, primary } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const disclaimer =
    '本地浏览器的显示刷新、反应设备、疲劳与速度准确权衡影响结果。预警差值不是个人恒定警觉水平，尚无本地年龄常模。',
  nextStep = '先比较漏答、提前作答与错向，再看时间差是否有足够的配对条件。'
const profile = (profileLabel: string, n: number) => ({
  tier: 'PILOT' as const,
  profileLabel,
  showProductIndex: false,
  participantConclusion: '观察箭头出现前短暂提示是否改变本次反应准备。',
  reportCaveats: ['本档共' + n + '题。', disclaimer],
})
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'alertingcue',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '非空间预警提示反应',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    disclaimer,
    practicalTips: [nextStep],
    suppressTips: false,
    protocols: { experience: profile('体验版', 24), standard: profile('标准版', 48), research: profile('研究版', 96) },
    reportReading: {
      version: '3.0.0',
      title: '一个提示怎样影响准备？',
      introduction: '正中央空心环有时提前短暂出现，等待同一位置的左右箭头。只在箭头出现后报告方向。',
      summary: {
        template: '本次有 {answeredCount} 次合格作答，答错方向 {errorCount} 次，漏答 {omissionCount} 次。',
        metricKeys: ['answeredCount', 'errorCount', 'omissionCount'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noUsableResponses'],
      metricGates: {},
      nextStep,
      chart: { kind: 'metrics', metricKeys: ['warnedMedianMs', 'unwarnedMedianMs'] },
      popular: {
        conceptTitle: '一个提示怎样影响准备？',
        concept: '比较同一学生在固定中央位置选择箭头方向时，有无非空间预警的准备时间变化。',
        takeaway: nextStep,
        exampleTitle: '准备好后再选择',
        example: '在课堂活动开始前听到预备提示，可能提前做好动作准备。',
        scene: 'signal',
        frames: [
          { title: '注视中央', text: '保持同一注视位置。' },
          { title: '短暂预警', text: '空心环只告诉你箭头快出现。' },
          { title: '选择方向', text: '看到箭头后用相应的一侧作答。' },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct: '比较同一学生在固定中央位置选择箭头方向时，有无非空间预警的准备时间变化。',
        procedure:
          '每24题配平有无预警、左右箭头、350/600/850毫秒预等待、300/550毫秒提示后间隔。中央环只显示100毫秒，不提供位置和方向。无提示题在相同时间保留十字。',
        interpretation:
          '仅用正确、150至不足1500毫秒的反应。相同方向、预等待与提示后间隔内先分别取中位数，再对无提示减有提示的配对差取中位数。至少六个配对条件、有效作答正确率高于50%、且纳入时间的反应来自同一种输入方式。正值代表本次有提示较快。',
        confounders: [
          '本地浏览器的显示刷新、反应设备、疲劳与速度准确权衡影响结果。预警差值不是个人恒定警觉水平，尚无本地年龄常模。',
          '适用于能辨认中央左右箭头、能稳定操作两键并通过练习的学龄学生。',
        ],
        metricNotes: Object.fromEntries(rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }])),
        configFields: [
          { key: 'totalTrials', label: '正式试次数' },
          { key: 'stimulusSetVersion', label: '刺激协议版本' },
        ],
      },
    },
  },
]
