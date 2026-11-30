import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'digitbackward',
    taxonomy: {
      label: "数字倒背",
      primary: "05.04",
      secondary: [],
      aliases: ["数字广度", "倒序数字广度", "逆背", "Digit Span Backward"],
      rationale: "保持数字后按逆序重现，以正确倒背的广度与正确试次数描述操作表现。",
      metrics: ["maxSpan", "totalCorrectTrials"],
      reviewedVersions: {
        "1.0.0/1.0.0": null,
      },
    },
    educationalPurpose: '把看到的数字倒着顺序回忆出来。',
    plainAbilityHint: '数字的倒序操作',
    interactionFamily: 'keypad_sequence',
    rtSensitivity: 'low',
    fineMotorSensitivity: 'low',
    adminScientificNotes: 'Backward digit span；主要构念为工作记忆操纵（verbal manipulation）。',
    knownLimitations: [
      '与顺背分开呈现，不合并为完整工作记忆。',
      '结果不是 Wechsler 分数或常模。',
    ],
    sourceNotes: ['Backward span 经典范式（公开文献描述）。'],
    rightsProvenance: 'internal-generated',
  }
