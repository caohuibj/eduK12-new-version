import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'orthographicposition',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '小学中高年级试用，需熟悉常用简化汉字。',
    knownLimitations: [
      '题目只涉及八种部件在常见左右或上下两部件字中的位置。字形学习、阅读经验和视觉辨认都会影响本次记录。',
      '本版本缺少儿童试测、年龄常模与信效度资料。',
    ],
    evidence: [],
  },
]
