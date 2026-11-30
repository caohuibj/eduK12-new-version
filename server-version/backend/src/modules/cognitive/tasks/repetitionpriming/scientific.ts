import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'repetitionpriming',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '能辨认简单线图并读懂物品名称的学生，建议先在小学中高年级试用。',
    knownLimitations: [
      '阅读名称、物品熟悉度、刻意回忆、答题策略及偶然猜测均可能影响差值。小题量的一次测量不能代表稳定能力。',
      '本版未有儿童样本、平行表等值、信效度和常模验证。',
    ],
    evidence: [],
  },
]
