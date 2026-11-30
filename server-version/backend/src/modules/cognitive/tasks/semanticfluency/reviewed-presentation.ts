import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
const metrics = {
  matched: {
    label: '词库确认词数',
    explanation: '按类别归一化并逐轮去重后，命中当前版本词库的词数。',
  },
  pending: {
    label: '待复核词数',
    explanation: '未命中词库、仍需核实的非重复回答。',
  },
  duplicates: {
    label: '轮内重复次数',
    explanation: '同一轮归一化后再次输入相同词的次数。',
  },
  validRounds: {
    label: '有效轮数',
    explanation: '完成且未发生中断的轮数，包括有效空答轮。',
  },
}
const procedure = '限时列出同一类别的词。只统计未中断轮次，每轮重复输入单列。'
const nextStep = '先看已确认和待核的数量。待核表示词库暂未收录，主试可单独核定。'
const disclaimer = '词库覆盖、类别熟悉度和输入速度影响结果。仅描述本次表现。'
export const reviewedPresentation: CognitiveParticipantPresentationV1 = {
  schemaVersion: 1,
  testType: 'semanticfluency',
  engineVersion: '1.1.0',
  scoringVersion: '1.1.0',
  presentationVersion: '3.0.0',
  title: '类别语义流畅性（可复核）',
  metrics,
  hiddenMetrics: [],
  singleHiddenMetrics: [],
  disclaimer,
  suppressTips: false,
  practicalTips: [nextStep],
  protocols: {
    experience: {
      tier: 'PILOT',
      profileLabel: '简短体验',
      participantConclusion: procedure,
      reportCaveats: ['本档有 2 轮找词，每轮 45 秒。', disclaimer],
      showProductIndex: false,
    },
    standard: {
      tier: 'PILOT',
      profileLabel: '常规任务',
      participantConclusion: procedure,
      reportCaveats: ['本档有 4 轮找词，每轮 45 秒。', disclaimer],
      showProductIndex: false,
    },
    research: {
      tier: 'PILOT',
      profileLabel: '研究变式',
      participantConclusion: procedure,
      reportCaveats: ['本档有 8 轮找词，每轮 45 秒。', disclaimer],
      showProductIndex: false,
    },
  },
  reportReading: {
    version: '3.0.0',
    title: '类别语义流畅性（可复核）',
    introduction: procedure,
    summary: {
      template: '有效 {validRounds} 轮，词库确认 {matched} 词，待核 {pending} 词。',
      metricKeys: ['validRounds', 'matched', 'pending'],
    },
    studentMetricKeys: ['matched', 'pending'],
    processMetricKeys: ['duplicates', 'validRounds'],
    withholdFlags: ['noValid'],
    metricGates: {},
    nextStep,
    illustration: 'sequence',
    popular: {
      conceptTitle: '这个任务测量什么',
      concept: '类别是寻找词语的线索。想到一个动物，有时会让你接着想起在相同环境中生活的其他动物。',
      takeaway: procedure,
      exampleTitle: '生活中的例子',
      example: '买水果前列清单时，先想到常买的，再换一个线索想当季的，也是在按类别提取词语。',
      scene: 'sequence',
      frames: [
        { title: '读清类别', text: '先确认这一轮要找的是动物还是水果。' },
        { title: '按词确认', text: '输入一个词后按回车，继续找下一个不同的词。' },
        { title: '阅读记录', text: '报告分别列出词库已确认、待复核和同轮重复的词数。' },
      ],
      boundary: disclaimer,
      metricHelp: metrics,
    },
    professional: {
      construct: '类别语义流畅性（可复核）',
      procedure,
      interpretation: nextStep,
      confounders: [disclaimer],
      metricNotes: Object.fromEntries(
        Object.entries(metrics).map(([key, m]) => [
          key,
          { definition: m.explanation, readingHint: nextStep },
        ]),
      ),
      configFields: [
        { key: 'totalTrials', label: '正式轮数' },
        { key: 'durationMs', label: '每轮时限（毫秒）' },
        { key: 'stimulusSetVersion', label: '材料版本' },
      ],
    },
  },
}
