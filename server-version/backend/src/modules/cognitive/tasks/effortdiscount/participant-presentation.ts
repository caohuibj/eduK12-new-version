import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '努力折扣选择',
  question = '奖励增加时会选择哪种工作？',
  construct = '以实际执行的规则切换认知负荷观察奖励水平与选择之间的关系。',
  disclaimer = '任务积分是虚拟奖励。规则切换能力、疲劳、算术熟悉度和成功预期影响选择；本版描述分奖励选择率。',
  nextStep = '结合每档选择机会、跳过题目与实际完成情况阅读。'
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
    testType: 'effortdiscount',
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
      introduction: '先体验两类工作：只判断奇偶，或在奇偶和大小之间交替。每轮自己选一类，再实际完成四题。',
      summary: {
        template: '本次有效区组 {validBlocks} 个，有效选择轮数 {offers}，交替规则选择数 {switchChoices}。',
        metricKeys: ['validBlocks', 'offers', 'switchChoices'],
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
        example: '固定规则答对至少三题得2分；交替规则每轮标出积分，也需答对至少三题。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '先体验两类工作：只判断奇偶，或在奇偶和大小之间交替。每轮自己选一类，再实际完成四题。',
          },
          { title: '实际作答', text: '固定规则答对至少三题得2分；交替规则每轮标出积分，也需答对至少三题。' },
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
          '两种工作均为四道分类，交替规则逐题更换判断。每组六个选择，交替奖励2、4、6分各两次，固定奖励恒为2分。显示实际正确数和任务积分。',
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
