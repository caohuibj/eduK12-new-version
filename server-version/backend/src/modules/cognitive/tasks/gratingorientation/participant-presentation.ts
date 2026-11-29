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
const title = '指腹光栅方向辨别'
const question = '宽度变化时，学生能否辨别沟槽方向？'
const construct = '主试遮挡学生视线，用商用标定光栅依次接触同一食指指腹，让学生二选一报告槽向。'
const disclaimer = '三档离散宽度只能夹定辨别阈值。皮肤状况、接触力和猜测会影响结果。'
const nextStep = '先看各宽度有效次数及正确率，只解释被相邻档夹定的 75% 水平。'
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
    testType: 'gratingorientation',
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
      introduction: '主试遮挡学生视线，用商用标定光栅依次接触同一食指指腹，让学生二选一报告槽向。',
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
        example: '先用明显宽槽示范沿指长和横过手指两种方向，各示范一次，再作答练习刺激。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '主试遮挡学生视线，用商用标定光栅依次接触同一食指指腹，让学生二选一报告槽向。',
          },
          { title: '实际作答', text: '先用明显宽槽示范沿指长和横过手指两种方向，各示范一次，再作答练习刺激。' },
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
          '使用槽脊等宽的 0.75、1.25、2.00 mm 光栅，按器材标定的恒定接触力垂直压触约一秒，禁止滑动。每宽度八次，纵横各四次。记录器材编号和施测手。',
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
