import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
  testType: 'letternumseries',
  taxonomy: {
    label: "字母数字重排",
    primary: "05.04",
    secondary: [],
    aliases: ["字母数字序列", "字母数字排序", "Letter-Number Sequencing"],
    rationale: "按要求分别重排混合序列中的数字与字母，以重排正确率描述信息操作。",
    metrics: ["overallAccuracy", "lettersAccuracy"],
    reviewedVersions: {
      "1.0.1/1.0.0": null,
    },
  },
  educationalPurpose: '字母和数字混着出现，回忆时字母按顺序、数字按大小分别重排。',
  plainAbilityHint: '在重排要求下保持与操作序列信息',
  interactionFamily: 'item_ordering',
  rtSensitivity: 'low',
  fineMotorSensitivity: 'low',
  adminScientificNotes: '字母与数字重排范式（Letter-Number Sequencing）；主要构念为工作记忆的重排/操作；字母序与数字序分别计分。被试人群变体（儿童/青少年/成人）通过独立 configVersion 承载难度差异（每试次字母数/数字数、序列长度），不得改动 scoringVersion 阈值或 presentationVersion 文案。',
  knownLimitations: [
    '排序策略（分组复述 vs 逐项更新）影响成绩。',
    '回忆阶段自定速，用时仅作描述。',
  ],
  sourceNotes: ['参考 Letter-Number Sequencing 的保持与排序结构，采用项目生成的序列。'],
  rightsProvenance: 'internal-generated',
}
