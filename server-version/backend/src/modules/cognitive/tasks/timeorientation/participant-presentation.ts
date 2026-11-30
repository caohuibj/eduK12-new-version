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
const title = '现实时间定向分测验'
const question = '在核实的当地时间下，学生能独立说出日期和星期吗？'
const construct =
  '在有明确发展评估目的的个别服务中，主试核实当地时间，分别询问日期和星期，登记首次回答及所需提示。'
const disclaimer = '相邻日期跨午夜、语言或日历经验可能影响作答。试测没有年龄常模。'
const nextStep = '区分独立正确与提示后正确，结合该次日期偏差和有效机会。'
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
    testType: 'timeorientation',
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
      introduction:
        '在有明确发展评估目的的个别服务中，主试核实当地时间，分别询问日期和星期，登记首次回答及所需提示。',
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
        example: '先用独立的演示情境说明可以回答「不知道」，不提示今天的正确答案。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '在有明确发展评估目的的个别服务中，主试核实当地时间，分别询问日期和星期，登记首次回答及所需提示。',
          },
          { title: '实际作答', text: '先用独立的演示情境说明可以回答「不知道」，不提示今天的正确答案。' },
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
          '确认真实对象和发展评估用途，移开可见日历。按施测地时区核实日期，先无提示询问，再按先一般线索、后选项的顺序询问未答对的项目。',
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
