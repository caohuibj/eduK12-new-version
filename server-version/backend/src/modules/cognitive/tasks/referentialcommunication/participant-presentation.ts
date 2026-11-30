import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '共同知识下的指称沟通',
  question = '你能按对方看到的物品作选择吗？',
  construct = '根据发话人所在位置和共享视野解释指称，分开记录听从非社会规则时的表现。',
  disclaimer =
    '规则保持、视觉搜索和物品大小辨别会影响作答。区组内机会有限，分母随材料中断变化；两种条件的差异不宜单独解释为社会能力。',
  nextStep = '先核对两个条件各有多少有效冲突机会，再看选中仅自己可见物品的次数及无冲突题的正确数。'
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
    testType: 'referentialcommunication',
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
        '有时同伴在架子对面，请按他能看到的物品选。有时屏幕会给出一条选格规则。每次先看本轮的指令。',
      summary: {
        template:
          '本次有 {validBlocks} 个有效区组，同伴条件误选背板诱项 {speakerIntrusions} 次，规则条件误选 {ruleIntrusions} 次。',
        metricKeys: ['validBlocks', 'speakerIntrusions', 'ruleIntrusions'],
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
        example: '背板挡住同伴的视线，通格两边都看得到。只在符合本轮条件的同类物品中比较大小。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '有时同伴在架子对面，请按他能看到的物品选。有时屏幕会给出一条选格规则。每次先看本轮的指令。',
          },
          {
            title: '实际作答',
            text: '背板挡住同伴的视线，通格两边都看得到。只在符合本轮条件的同类物品中比较大小。',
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
          '同等格数、背板和物品类别下，交叉安排同伴指令与非社会规则、背板诱项冲突与无冲突、最大与最小要求。每组八次选择。',
        interpretation: nextStep,
        confounders: [disclaimer, '失焦或材料时序异常时排除整个正式区组。'],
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
