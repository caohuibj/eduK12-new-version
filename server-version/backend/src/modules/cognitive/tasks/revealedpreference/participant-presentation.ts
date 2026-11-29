import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '奖励组合的显示偏好选择',
  question = '预算变化时，选择是否一致？',
  construct = '在不同价格与预算下观察两种虚拟奖励的实际组合选择及其一致性。',
  disclaimer =
    '适用于理解整数价格和预算的学生。有限的虚拟商品、离散单位及偏好稳定假设影响解释；违反次数不能评定个人决策优劣。',
  nextStep = '先看总选择和可比对数，再读违反数及重复选择。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '个区组。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'revealedpreference',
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
      introduction: '用每轮给定的积分挑选星和叶的组合。两者的价格会变化，可选任一买得起的组合。',
      summary: {
        template: '本次有效区组 {validBlocks} 个，GARP违反有序对 {garpViolations}，预算选择轮数 {purchases}。',
        metricKeys: ['validBlocks', 'garpViolations', 'purchases'],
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
        example: '一颗星2分、一片叶1分，3分可以买一星一叶。各轮积分独立，组合按个人喜好选择。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '用每轮给定的积分挑选星和叶的组合。两者的价格会变化，可选任一买得起的组合。',
          },
          {
            title: '实际作答',
            text: '一颗星2分、一片叶1分，3分可以买一星一叶。各轮积分独立，组合按个人喜好选择。',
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
          '每组8轮含两种重复预算。用实际支出而非预算上限构造直接显示偏好，求传递闭包。可达有序对在反向严格便宜时计GARP违反。同一组内比较。',
        interpretation: nextStep,
        confounders: [disclaimer, '切窗或定时呈现异常排除整个区组。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式区组数' },
          { key: 'stimulusSetVersion', label: '材料版本' },
        ],
      },
    },
  },
]
