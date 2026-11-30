import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    {
      label,
      ...(unit === 'score' ? { displayUnit: k.endsWith('CueLevel') ? '级' : '天' } : { valueUnit: unit }),
      explanation,
    },
  ]),
)
const title = '现实场所定向分测验'
const question = '学生能独立判断自己所处的真实场所吗？'
const construct = '在有明确发展评估目的的个别服务中，现场核实所在建筑的用途和所在房间的功能，再询问学生。'
const disclaimer = '首次到访及场所称谓差异会影响作答。结果只反映本次场景。'
const nextStep = '分别看建筑与房间的独立作答和提示获益。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '份正式材料。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'placeorientation',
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
      standard: profile('标准版', 1),
      research: profile('科研版', 1),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction: '在有明确发展评估目的的个别服务中，现场核实所在建筑的用途和所在房间的功能，再询问学生。',
      summary: {
        template: '有效观察 {validItems} 项，未能观察 {unavailable} 项，中断材料 {interrupted} 份。',
        metricKeys: ['validItems', 'unavailable', 'interrupted'],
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
        example: '用与当前场所无关的示例练习先独立回答、再接受提示。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '在有明确发展评估目的的个别服务中，现场核实所在建筑的用途和所在房间的功能，再询问学生。',
          },
          { title: '实际作答', text: '用与当前场所无关的示例练习先独立回答、再接受提示。' },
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
          '主试先核实此处真实位置及可接受的别称，在纸上备好答案。先开放询问，再给功能线索，最后给备选项，仅登记达到正确的提示级别。',
        interpretation: nextStep,
        confounders: [disclaimer, '请结合未能观察的项目及中断记录解读。'],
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
