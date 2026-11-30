import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'wordlist',
    taxonomy: {
      label: "中文词表自由回忆",
      primary: "06.01",
      secondary: [],
      aliases: ["词表学习", "言语学习", "词表记忆"],
      rationale: "学习词表并回忆本次呈现的词，按即时回忆、学习增益与延迟回忆指标描述事件记忆。",
      metrics: ["immediateAccuracy", "learningGain", "delayedRecallAccuracy"],
      reviewedVersions: {
        "1.0.0/1.0.0": null,
      },
    },
    educationalPurpose: '记住一组词语，然后凭记忆打出来。',
    plainAbilityHint: '词语记忆',
    interactionFamily: 'typed_recall',
    rtSensitivity: 'low',
    fineMotorSensitivity: 'moderate',
    adminScientificNotes: '中文词表自由回忆；v1 taxonomy 无对应 domain，standalone；词库不可跨语言共享参考。',
    knownLimitations: [
      '词频与教育暴露影响成绩，不能跨语言/地区直接比较。',
      '输入归一化只清理格式/空白/标点与英文大小写。',
    ],
    sourceNotes: ['自由回忆范式（内部中文词库 chinese-wordlist-v1.0.0）。'],
    rightsProvenance: 'internal-generated 冻结词库',
  }
