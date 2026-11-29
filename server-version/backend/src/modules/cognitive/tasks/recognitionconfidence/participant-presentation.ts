import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '再认判断的信心辨别',
  question = '信心能区分答对和答错吗？',
  construct = '在实际对错相配的旧新再认判断中，比较正确与错误判断的信心等级。',
  disclaimer =
    '词汇熟悉度、识字和一级再认表现影响机会数，尤其需防止全对时误读。显示下限用于试测，尚无分龄常模。',
  nextStep = '先看一级再认正确率和两侧的有效数，再读信心辨别。'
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
    testType: 'recognitionconfidence',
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
      introduction: '先记住一组词。之后每个词先判断本组是否见过，再独立报告对刚才判断的信心。',
      summary: {
        template: '本次有效区组 {validBlocks} 个，再认判断数 {judgments}，旧词命中 {hits}。',
        metricKeys: ['validBlocks', 'judgments', 'hits'],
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
        example: '熟悉一个词也可能是这一组第一次见。信心可以低，也可以高。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '先记住一组词。之后每个词先判断本组是否见过，再独立报告对刚才判断的信心。',
          },
          { title: '实际作答', text: '熟悉一个词也可能是这一组第一次见。信心可以低，也可以高。' },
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
          '每组先看6词，再判断6旧6新。用每个有信心的正确判断与有信心的错误判断两两比较，同档计半；两侧各至少2次才显示二型ROC面积。',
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
