import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, unit, explanation]) => [
    k,
    {
      label,
      ...(unit === 'score'
        ? { displayUnit: k.endsWith('Seconds') ? '秒' : k.endsWith('Mm') ? 'mm' : '天' }
        : { valueUnit: unit }),
      explanation,
    },
  ]),
)
const title = '有意义与无意义手势模仿'
const question = '模仿熟悉和陌生手势时，哪些动作特征得以保留？'
const construct = '主试按标准脚本示范，学生观察后模仿，两位现场观察者独立记录手形、方向和顺序。'
const disclaimer = '陌生手势的意义依文化而变，身体活动范围及示范一致性会影响评分。'
const nextStep = '按动作类别看两位观察者均确认的正确特征，同时查看分歧数。'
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
    testType: 'gestureimitation',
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
      introduction: '主试按标准脚本示范，学生观察后模仿，两位现场观察者独立记录手形、方向和顺序。',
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
        example: '主试示范张开手掌后握拳。两位观察者分别在纸上标记手形、方向、顺序，再登记结果。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '主试按标准脚本示范，学生观察后模仿，两位现场观察者独立记录手形、方向和顺序。',
          },
          {
            title: '实际作答',
            text: '主试示范张开手掌后握拳。两位观察者分别在纸上标记手形、方向、顺序，再登记结果。',
          },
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
          '主试坐在同侧，使用同侧手，从统一起始位示范一次。两位不同观察者独立在空白评分纸上按三个维度记对错，禁止协商后补记。',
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
