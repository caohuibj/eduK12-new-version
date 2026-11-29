import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '限时自选重学',
  question = '怎样分配有限的重学时间？',
  construct = '在相等时间和重学机会下记录实际分配，再比较自选与指定条件的前后回忆变化。',
  disclaimer = '材料难度、输入与内容熟悉度可能影响差值。小样本内的收益差不能单独归因于学习策略。',
  nextStep = '同时看选择机会、重复选择与两种安排的前后回忆。'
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
    testType: 'selectiverestudy',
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
        '两轮分别学习新词对、先回忆、重学、再回忆。自选轮每个时段选一项，指定轮按系统给定的项目重学。',
      summary: {
        template:
          '本次有效区组 {validBlocks} 个，重学初次未答对的项目次数 {weakPicks}，每个条件的项目数 {itemsPerArm}。',
        metricKeys: ['validBlocks', 'weakPicks', 'itemsPerArm'],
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
        example: '可重学刚才忘记的词，也可再次选同一项。每次选择结束后才显示完整词对。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '两轮分别学习新词对、先回忆、重学、再回忆。自选轮每个时段选一项，指定轮按系统给定的项目重学。',
          },
          { title: '实际作答', text: '可重学刚才忘记的词，也可再次选同一项。每次选择结束后才显示完整词对。' },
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
          '每组含两个四词对条件，组内词对不重合。每边三个时段，各3秒选择或预告及1.8秒呈现。自选可重复；固定安排无放回。条件先后跨种子配平，后续组交替。',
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
