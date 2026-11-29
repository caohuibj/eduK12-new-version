import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '普通话口头故事理解',
  question = '听完故事，能找到哪些线索？',
  construct = '在普通话口头叙事中提取明示信息、理解人物目标并作因果推断。',
  disclaimer =
    '合成普通话、家庭语言、听力、短时记忆及设备影响表现。每类仅两题，候选版本的分龄可懂度、难度等值和重测尚待核实。',
  nextStep = '先看听完整的故事数，再在各自的有效题数内读明示信息、角色目标和因果推断答对数。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '篇正式故事。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'mandarinstory',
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
      experience: profile('体验版', 2),
      standard: profile('标准版', 2),
      research: profile('科研版', 2),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction: '听两篇原创普通话故事。每篇听完三个问题和选项，分别选择一个答案，也可以主动跳过。',
      summary: {
        template: '本次听完整 {validStories} 篇故事，另有 {excludedStories} 篇被中断。',
        metricKeys: ['validStories', 'excludedStories'],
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
        example: '问题问谁拿走了球，请根据刚才听到的故事作答。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '听两篇原创普通话故事。每篇听完三个问题和选项，分别选择一个答案，也可以主动跳过。',
          },
          { title: '实际作答', text: '问题问谁拿走了球，请根据刚才听到的故事作答。' },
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
          '每次按冻结种子分配 A 或 B 套。每套两篇故事，每篇三个口头三选一问题。正式播放只听一次，开始前用独立故事练习；播放中断的整篇排除。',
        interpretation: nextStep,
        confounders: [disclaimer, '设备播放中断影响整篇可用性。'],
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
