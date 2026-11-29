import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'beliefaccess',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '小学一至三与四至六年级分档试用，能独立读懂该档故事与练习。',
    knownLimitations: [
      '尚未完成分龄儿童认知访谈、信度与效度研究或年龄常模。',
      '低年级可能受识字与记忆负荷影响。高年级题包含对他人信念的再推断，两组材料未经等值研究。',
      '个人在故事中的选择不能用于判断共情、社交能力或临床状况。',
    ],
    evidence: [],
  },
]
