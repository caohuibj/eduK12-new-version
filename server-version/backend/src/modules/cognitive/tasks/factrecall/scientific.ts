import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'factrecall',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '小学一至二、三至四、五至六年级分档，能用中文读题并独立输入短答案。',
    knownLimitations: [
      '开放答案词表可能遗漏合理表达。当前无法根据单题推断知识缺陷。',
      '小学一至六年级分三档，材料尚待目标年级认知访谈、等值及常模研究。识字、输入法能力和课程经历影响答题。',
    ],
    evidence: [],
  },
]
