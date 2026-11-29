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
const title = '人物与自我定向分测验'
const question = '学生能否确认自身身份及现场熟悉人物的角色？'
const construct = '在有明确发展评估目的的个别服务中，核实身份与现场熟悉者的关系，分别记录自我及人物定向。'
const disclaimer = '在场者不熟悉时该项目无法判定。语言、关系称谓和作答方式影响解释。'
const nextStep = '查看自我与熟人角色两项，无可核实参照的项目单列。'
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
    testType: 'personorientation',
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
      introduction: '在有明确发展评估目的的个别服务中，核实身份与现场熟悉者的关系，分别记录自我及人物定向。',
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
        example: '用虚构人物示范按角色作答。正式施测只登记正确情况和提示等级。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '在有明确发展评估目的的个别服务中，核实身份与现场熟悉者的关系，分别记录自我及人物定向。',
          },
          { title: '实际作答', text: '用虚构人物示范按角色作答。正式施测只登记正确情况和提示等级。' },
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
          '先从获授权的现场参照核实本人及确实熟悉的在场者，认可常用称呼。自身身份和熟人关系分别独立询问，必要时依次给予线索与选择。',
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
