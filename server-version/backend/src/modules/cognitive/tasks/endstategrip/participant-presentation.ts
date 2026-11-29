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
const title = '终态舒适性抓握规划'
const question = '学生是否在起手时就为最后的姿势作了准备？'
const construct =
  '学生用指定手从水平支架取双色杆，将指定颜色端向下插入底座。主试先记初始拇指朝向，再看最终姿势。'
const disclaimer = '该装置上的拇指朝上只是终态舒适的操作定义。握力、关节活动和杆的摆放均影响表现。'
const nextStep = '按目标端查看预先适配握法、换握及插入成功的机会。'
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
    testType: 'endstategrip',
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
      introduction:
        '学生用指定手从水平支架取双色杆，将指定颜色端向下插入底座。主试先记初始拇指朝向，再看最终姿势。',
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
        example: '学生先练习将单色示教杆一端插入底座，主试练习观察拇指方向。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '学生用指定手从水平支架取双色杆，将指定颜色端向下插入底座。主试先记初始拇指朝向，再看最终姿势。',
          },
          { title: '实际作答', text: '学生先练习将单色示教杆一端插入底座，主试练习观察拇指方向。' },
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
          '用同一根 25 cm 长、约 2.5 cm 直径的轻杆及匹配底座。固定支架高度、身体中线和杆的左右颜色，逐次按指令换目标端。记录实际施测手。',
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
