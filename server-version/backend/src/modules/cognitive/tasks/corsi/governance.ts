import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'corsi',
    taxonomy: {
      label: "空间方块广度",
      primary: "05.02",
      secondary: [],
      aliases: ["Corsi", "Corsi 方块", "空间广度", "Corsi 视空间广度"],
      rationale: "保持方块位置的出现顺序并按序重现，以最长正确序列描述空间短时保持。",
      metrics: ["maxSpan"],
      reviewedVersions: {
        "1.0.0/1.0.0": null,
      },
    },
    educationalPurpose: '记住方块亮起的顺序，再按同样顺序点回来。',
    plainAbilityHint: '视空间记忆',
    interactionFamily: 'click_sequence',
    rtSensitivity: 'low',
    fineMotorSensitivity: 'low',
    adminScientificNotes: 'Corsi Block-Tapping 范式；主要构念为视空间短时存储。',
    knownLimitations: [
      '与数字广度分开解释，不合并记忆总分。',
      '屏幕布局差异会影响序列难度。',
    ],
    sourceNotes: ['Corsi (1972)；Kessels et al. (2000) 标准化讨论。'],
    rightsProvenance: 'internal-generated',
  }
