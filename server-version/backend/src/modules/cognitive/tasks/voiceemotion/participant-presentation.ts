import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { primary, rows } from './definitions'
const metrics = Object.fromEntries(
  rows.map(([k, label, valueUnit, explanation]) => [k, { label, valueUnit, explanation }]),
)
const title = '普通话声音情绪辨认',
  question = '同样的话，听起来是什么语气？',
  construct = '根据普通话中性句的合成韵律线索辨认四种设计语气。',
  disclaimer =
    '标签为制备时设定的目标语气，两种虚拟声线来自同一基声。真实情绪表达、不同真人声音和目标年龄可懂度仍需独立验证。',
  nextStep = '先看每种语气听清且已答的段数，再读与该设计标签一致的比例。'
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
    testType: 'voiceemotion',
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
      introduction: '听一段合成的普通话，选它听起来最像的语气。句子的内容是中性的。每段正式音只播一次。',
      summary: {
        template: '本次呈现 {offered} 段有效区组材料，其中未听清 {unheard} 段，听完主动跳过 {skipped} 段。',
        metricKeys: ['offered', 'unheard', 'skipped'],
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
        example: '同一句「桌上放着一本书」，说话的起伏和节奏不同，听起来的语气也会不同。',
        scene: 'signal',
        frames: [
          {
            title: '理解任务',
            text: '听一段合成的普通话，选它听起来最像的语气。句子的内容是中性的。每段正式音只播一次。',
          },
          { title: '实际作答', text: '同一句「桌上放着一本书」，说话的起伏和节奏不同，听起来的语气也会不同。' },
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
          '每组八段普通话，交叉平衡四种设计语气和两个虚拟声线配置。完整播完才能选语气，主动跳过和未听清分别计数。每种语气分别报告已答数及与设计标签的一致率。',
        interpretation: nextStep,
        confounders: [disclaimer, '播放中断或失焦影响声音观察；区组级与单段排除分别计数。'],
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
