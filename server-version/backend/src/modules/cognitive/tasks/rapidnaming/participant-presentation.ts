import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    { label, ...(unit === 'score' ? { displayUnit: '个/秒' } : { valueUnit: unit }), explanation },
  ]),
)
const title = '快速连续命名',
  question = '连续命名一页熟悉图片需要多久？',
  construct = '在已确认熟悉的图版上连续快速提取图名，记录完成时间和错误情况。',
  disclaimer =
    '操作采用主试计时，保留每格核对结果。口语熟悉度、构音、视觉扫描与按键反应影响结果。没有录制学生声音，需实测计时和观察者一致性。',
  nextStep = '先核对有效页、自纠和错误，再参考完整页的总时间和每秒最终正确命名数。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '份正式图版。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'rapidnaming',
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
      introduction: '先核对五种熟悉图片，再让学生逐行连续说出图名。由主试记录全页时间和各位置的错误或自纠。',
      summary: {
        template: '有效图版 {validSheets} 页，明确错误 {errors} 格，遗漏 {omitted} 格。',
        metricKeys: ['validSheets', 'errors', 'omitted'],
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
        example: '例如同一幅雨伞图可接受「伞」或「雨伞」。先熟悉图名，再看连续命名。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '先核对五种熟悉图片，再让学生逐行连续说出图名。由主试记录全页时间和各位置的错误或自纠。',
          },
          { title: '实际作答', text: '例如同一幅雨伞图可接受「伞」或「雨伞」。先熟悉图名，再看连续命名。' },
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
          '预先核对五类图形名称及可接受说法。正式每页六行，每行五图，项目各出现六次；主试在末项说完时停止计时，再按位置核对错误、遗漏和自纠。',
        interpretation: nextStep,
        confounders: [disclaimer, '失焦、中断或逐格无法可靠判定时排除整页。'],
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
