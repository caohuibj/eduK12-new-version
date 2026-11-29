import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'
export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'voiceemotion',
  taxonomy: {
    label: '普通话声音情绪辨认',
    primary: '13.02',
    secondary: [],
    aliases: ['情绪韵律', 'affective prosody', '语音情绪识别'],
    rationale: '根据普通话中性句的合成韵律线索辨认四种设计语气。',
    metrics: ['calmRate', 'joyRate', 'sadRate', 'angerRate'],
    reviewedVersions: { '1.0.0/1.0.0': null },
  },
  educationalPurpose: '根据普通话中性句的合成韵律线索辨认四种设计语气。',
  plainAbilityHint: '同样的话，听起来是什么语气？',
  interactionFamily: 'button_choice',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes:
    '每组八段普通话，交叉平衡四种设计语气和两个虚拟声线配置。完整播完才能选语气，主动跳过和未听清分别计数。每种语气分别报告已答数及与设计标签的一致率。',
  knownLimitations: [
    '标签为制备时设定的目标语气，两种虚拟声线来自同一基声。真实情绪表达、不同真人声音和目标年龄可懂度仍需独立验证。',
  ],
  sourceNotes: ['https://pubmed.ncbi.nlm.nih.gov/36229474/'],
  rightsProvenance:
    '原创中性句与韵律参数，沿用权利来源有记录的超文合成基声；声音出处、配方及指纹见本版声音说明。',
}
