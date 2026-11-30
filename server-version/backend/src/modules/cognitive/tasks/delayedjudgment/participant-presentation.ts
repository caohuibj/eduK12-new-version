import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '延迟学习判断',
  question = '预估能想起的词，后来想起了吗？',
  construct = '将每一条延迟、仅有线索的学习判断与同一项目的实际线索回忆配对。',
  disclaimer = '识字、中文输入、配对难度与延迟长度都会影响表现。结果描述本次预测的区分度，尚待儿童试测。',
  nextStep = '同时读回忆率、正确与未回忆数及预测区分度。'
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
    testType: 'delayedjudgment',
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
      introduction: '学习配对词。短暂等待后只看第一个词，预测稍后能否想起搭档，最后实际输入搭档。',
      summary: {
        template: '本次有效区组 {validBlocks} 个，预测回忆配对数 {items}，正确回忆项目 {recalled}。',
        metricKeys: ['validBlocks', 'items', 'recalled'],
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
        example: '例如学过「小船—月亮」，预测时只见「小船」。最后凭记忆输入「月亮」。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '学习配对词。短暂等待后只看第一个词，预测稍后能否想起搭档，最后实际输入搭档。',
          },
          { title: '实际作答', text: '例如学过「小船—月亮」，预测时只见「小船」。最后凭记忆输入「月亮」。' },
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
          '每组6对；学完后有12秒间隔，打乱预测顺序，再经3秒转换进入独立回忆。用正确与未能回忆两类预测等级求秩面积，同级计半，每类至少2项。',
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
