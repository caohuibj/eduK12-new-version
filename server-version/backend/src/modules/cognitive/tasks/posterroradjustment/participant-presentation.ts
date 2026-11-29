import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { rows, primary } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([key, label, valueUnit, explanation]) => [key, { label, valueUnit, explanation }]),
)
const nextStep = '先看本次犯错数和可匹配对数，再一起阅读速度和正确率的变化。',
  disclaimer =
    '错后改变可能受错误的稀少性、惊异和速度准确权衡影响。四对是试测报告显示下限。尚无分龄常模或重测信度证据。',
  title = '错误后的行为调整',
  question = '出错之后，下一题怎样作答？',
  construct = '比较同一学生错后与对后下一次方向选择的速度与正确率。'
function profile(profileLabel: string, n: number) {
  return {
    tier: 'PILOT' as const,
    profileLabel,
    showProductIndex: false,
    participantConclusion: construct,
    reportCaveats: ['本档共' + n + '题。', disclaimer],
  }
}
export const participantPresentations: CognitiveParticipantPresentationV1[] = [
  {
    schemaVersion: 1,
    testType: 'posterroradjustment',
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
      experience: profile('体验版', 32),
      standard: profile('标准版', 96),
      research: profile('科研版', 192),
    },
    reportReading: {
      version: '3.0.0',
      title: question,
      introduction:
        '五个箭头中只判断中央方向。每32题平衡中央方向及侧翼一致性，组内连续作答，正式环节不告知正误。',
      summary: {
        template:
          '本次有 {answeredCount} 次合格选择，方向错误 {errorCount} 次，可用于反应时比较的有 {speedPairs} 对。',
        metricKeys: ['answeredCount', 'errorCount', 'speedPairs'],
      },
      studentMetricKeys: primary,
      processMetricKeys: Object.keys(metrics).filter((k) => !primary.includes(k)),
      withholdFlags: ['noUsableResponses'],
      metricGates: {},
      nextStep,
      popular: {
        conceptTitle: question,
        concept: construct,
        takeaway: nextStep,
        exampleTitle: '中央箭头示例',
        example: '刚在一道箭头题中按错，再看下一题时可能更慢，也可能更谨慎。',
        scene: 'signal',
        frames: [
          {
            title: '看中央箭头',
            text: '只判断一排正中间的方向。',
          },
          {
            title: '继续下一题',
            text: '即使按错也继续作答。',
          },
          {
            title: '比较下一反应',
            text: '将相同条件下的错后和对后表现配对。',
          },
        ],
        boundary: disclaimer,
        metricHelp: Object.fromEntries(
          primary.map((k) => [k, { label: metrics[k].label, explanation: metrics[k].explanation }]),
        ),
      },
      professional: {
        construct,
        procedure:
          '五个箭头中只判断中央方向。每32题平衡中央方向及侧翼一致性，组内连续作答，正式环节不告知正误。',
        interpretation:
          '前后题都须有效作答，反应至下一目标为220至650毫秒；按组、前后冲突、目标方向重复或转换及输入方式匹配。每个错后反应取最近的未用对后反应作对照，各指标至少4对。',
        confounders: [disclaimer, '设备显示、输入方式及对规则的理解影响方向选择。'],
        metricNotes: Object.fromEntries(
          rows.map(([k, , , definition]) => [k, { definition, readingHint: nextStep }]),
        ),
        configFields: [
          { key: 'totalTrials', label: '正式题数' },
          { key: 'stimulusSetVersion', label: '箭头协议版本' },
        ],
      },
    },
  },
]
