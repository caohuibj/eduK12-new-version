import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { measures, main, detail, disclaimer } from './definitions'
const metrics = Object.fromEntries(
  measures.map((m) => [m.key, { label: m.label, explanation: m.explanation }]),
)
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'gradcpt',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    presentationVersion: '3.0.0',
    title: '渐变持续操作',
    experienceHeadline: 'omissionRate',
    metrics,
    hiddenMetrics: [],
    singleHiddenMetrics: [],
    suppressTips: false,
    practicalTips: ['先分别看城市和山景各有几次机会，再看正确城市反应的用时与波动。'],
    disclaimer,
    protocols: {
      experience: {
        tier: 'PILOT',
        profileLabel: '体验版',
        participantConclusion: '城市照片渐渐出现时按一下，山景照片出现时忍住不按。每次按后松开。',
        reportCaveats: [
          '体验版有10次山景机会，每次占10个百分点；研究版有32次，每次占3.125个百分点。设备、视力和疲劳会影响本次表现；没有同龄常模或临床界值。',
        ],
        showProductIndex: false,
      },
      research: {
        tier: 'PILOT',
        profileLabel: '研究版',
        participantConclusion: '城市照片渐渐出现时按一下，山景照片出现时忍住不按。每次按后松开。',
        reportCaveats: [
          '体验版有10次山景机会，每次占10个百分点；研究版有32次，每次占3.125个百分点。设备、视力和疲劳会影响本次表现；没有同龄常模或临床界值。',
        ],
        showProductIndex: false,
      },
    },
    reportReading: {
      version: '3.0.0',
      title: '渐变持续操作',
      introduction: '城市照片渐渐出现时按一下，山景照片出现时忍住不按。每次按后松开。',
      summary: {
        template:
          '本次有 {goCount} 次城市机会，漏按 {omissionCount} 次；有 {noGoCount} 次山景机会，误按 {falseAlarmCount} 次。',
        metricKeys: ['goCount', 'omissionCount', 'noGoCount', 'falseAlarmCount'],
      },
      studentMetricKeys: main,
      processMetricKeys: detail,
      withholdFlags: ['interrupted', 'paintStall', 'noResponse'],
      metricGates: {},
      nextStep: '先分别看城市和山景各有几次机会，再看正确城市反应的用时与波动。',
      illustration: 'sequence',
      popular: {
        conceptTitle: '渐变持续操作',
        concept: '连续看片时，既要持续保持同一条规则，也要区别眼前是什么照片。',
        takeaway: '先分别看城市和山景各有几次机会，再看正确城市反应的用时与波动。',
        exampleTitle: '一次作答',
        example: '看到城市街道时按下并松开；山景出现时等着看下一张。',
        scene: 'sequence',
        frames: [
          { title: '观察', text: '看连续变化的照片' },
          { title: '追踪变化', text: '城市按一次后松开' },
          { title: '作答', text: '遇到山景不按' },
        ],
        boundary: disclaimer,
        metricHelp: metrics,
      },
      professional: {
        construct:
          '需在不间断的城市与山景渐变中维持既定按键规则，分别观察漏答、误按及个体内正确反应用时波动。',
        procedure:
          '310×256 CSS 像素固定图框，800毫秒渐变，完整序列前后各一张边界图。体验版100张（90城市、10山景），研究版300张（268城市、32山景）。逐帧计算透明度，依既有归属算法绑定实测输入，不补造漏帧。',
        interpretation:
          '分别解释命中和误按，并同时报告用时样本数。用时波动只在至少两次命中时计算；提前结束或连续渐变被明显打断时保留记录并撤下表现解释。',
        confounders: [disclaimer],
        metricNotes: Object.fromEntries(
          measures.map((m) => [
            m.key,
            {
              definition: m.explanation,
              readingHint: '先分别看城市和山景各有几次机会，再看正确城市反应的用时与波动。',
            },
          ]),
        ),
        configFields: [{ key: 'imageCount', label: '图片总数' }],
      },
    },
  },
]
