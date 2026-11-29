import type { CognitiveLibraryCatalogEntry } from '../../library/catalog-contract'

export const catalog: CognitiveLibraryCatalogEntry = {
    testType: 'memory',
    taxonomy: {
      label: "数字顺背",
      primary: "05.01",
      secondary: [],
      aliases: ["数字广度", "数字广度顺背", "顺序数字广度", "Digit Span Forward"],
      rationale: "原顺序重现数字，按最长正确序列描述言语与符号信息的短时保持。",
      metrics: ["maxSpan"],
      reviewedVersions: {
        "1.0.0/1.0.0": {
          metrics: ["maxSpan", "levelsPassed"],
        },
        "1.0.0/1.1.0": {
          metrics: ["maxSpan", "totalCorrectTrials"],
        },
      },
    },
    educationalPurpose: '记住越来越长的数字序列，挑战短时记忆容量。',
    plainAbilityHint: '短时记忆容量',
    interactionFamily: 'keypad_sequence',
    rtSensitivity: 'low',
    fineMotorSensitivity: 'low',
    adminScientificNotes: '数字广度顺背（forward digit span）；主要构念为言语短时存储。',
    knownLimitations: [
      'maxSpan 只描述本次任务容量，不是标准化记忆等级。',
      '与倒背任务分开解释，不合并记忆总分。',
    ],
    sourceNotes: ['Digit span 经典范式；Woods et al. (2011) J Clin Exp Neuropsychol。'],
    rightsProvenance: 'internal-generated',
  }
