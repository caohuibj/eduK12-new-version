import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
const metrics = {
  completionTimeMs: {
    label: '累计正确步骤用时',
    explanation: '限时内正确且未中断的步骤用时之和。',
  },
  partACompletionTimeMs: { label: 'A 段有效用时', explanation: 'A 段限时内正确且未中断的步骤用时之和。' },
  partBCompletionTimeMs: { label: 'B 段有效用时', explanation: 'B 段限时内正确且未中断的步骤用时之和。' },
  meanCorrectStepTimeMs: { label: '有效步骤平均用时', explanation: '用所有限时内正确且未中断的步骤计算。' },
  errorRate: { label: '错误尝试比例', explanation: '选错目标的次数占全部选择次数的比例。' },
  errorCount: {
    label: '错误次数',
    explanation: '点选错误目标的次数。',
  },
  completedStepCount: {
    label: '有效完成步骤',
    explanation: '在时限内完成且没有中断的步骤数。',
  },
  omissionRate: {
    label: '遗漏比例',
    explanation: '遗漏或超时的步骤占计划步骤的比例。',
  },
  setShiftCostMs: {
    label: 'B 减 A 平均用时',
    explanation: 'A、B 各有至少八成有效步骤时，计算 B 段与 A 段平均正确步骤用时之差。',
  },
}
const procedure = '按规则自行确定下一目标。A 段按数字顺序，B 段交替选数字和字母。'
const nextStep = '先看有效步骤、错误和超时。页面中断的步骤不计入平均用时。'
const disclaimer = '用时受动作、设备与英文字母熟悉程度影响。仅描述本次表现。'
export const reviewedPresentation: CognitiveParticipantPresentationV1 = {
  schemaVersion: 1,
  testType: 'trailmaking',
  engineVersion: '1.1.0',
  scoringVersion: '1.1.0',
  presentationVersion: '3.0.0',
  title: '顺序连线（自主搜索）',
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
      reportCaveats: ['A 部分 12 步，只报告数字搜索。', disclaimer],
      showProductIndex: false,
    },
    standard: {
      tier: 'PILOT',
      profileLabel: '常规任务',
      participantConclusion: procedure,
      reportCaveats: ['A、B 各 12 步，分别观察两种规则。', disclaimer],
      showProductIndex: false,
    },
    research: {
      tier: 'PILOT',
      profileLabel: '研究变式',
      participantConclusion: procedure,
      reportCaveats: ['A、B 各 24 步，分别观察两种规则。', disclaimer],
      showProductIndex: false,
    },
  },
  reportReading: {
    version: '3.0.0',
    title: '顺序连线（自主搜索）',
    introduction: procedure,
    summary: {
      template: '完成 {completedStepCount} 个有效步骤，错误 {errorCount} 次。',
      metricKeys: ['completedStepCount', 'errorCount'],
    },
    studentMetricKeys: ['completionTimeMs', 'errorCount'],
    processMetricKeys: ['completedStepCount', 'omissionRate', 'setShiftCostMs'],
    withholdFlags: ['insufficientCompletedSteps'],
    metricGates: {},
    hiddenByProfile: { experience: ['setShiftCostMs', 'partBCompletionTimeMs'] },
    nextStep,
    illustration: 'rules',
    popular: {
      conceptTitle: '这个任务测量什么',
      concept: '先认清当前规则，再在散布的目标中找到符合规则的一项。B 段还要记住数字和字母的轮换。',
      takeaway: procedure,
      exampleTitle: '生活中的例子',
      example: '逐项核对两张清单时，你既要记住轮到哪张，也要在那张清单中找到下一项。',
      scene: 'rules',
      frames: [
        { title: '记住顺序', text: 'A 段依次寻找数字。' },
        { title: '保持交替', text: 'B 段在数字和字母间轮换。' },
        { title: '阅读记录', text: '结合作答步数、用时和纠错次数阅读。' },
      ],
      boundary: disclaimer,
      metricHelp: metrics,
    },
    professional: {
      construct: '顺序连线（自主搜索）',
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
        { key: 'form', label: '规则组合' },
        { key: 'stepTimeoutMs', label: '每步时限（毫秒）' },
        { key: 'stimulusSetVersion', label: '材料版本' },
      ],
    },
  },
}
