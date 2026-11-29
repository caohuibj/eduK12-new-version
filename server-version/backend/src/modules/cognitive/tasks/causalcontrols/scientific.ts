import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'causalcontrols',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '小学三至六年级试用，能读懂假设实验条件与练习。',
    knownLimitations: [
      '尚未完成小学三至六年级试测、跨题难度标定或年龄常模。',
      '书面理解、实验课经验和领域知识可影响作答；均为限定条件的假设记录。',
    ],
    evidence: [],
  },
]
