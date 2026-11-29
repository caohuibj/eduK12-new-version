import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'sceneperspective',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '小学中高年级试用，需能分辨图中物体和方向标记。',
    knownLimitations: [
      '地图理解、三维图形和近大远小的辨认都会影响成绩。数据描述本次三个物体和四个观察位置的任务。',
      '本版本缺少儿童试测、年龄常模与信效度资料。',
    ],
    evidence: [],
  },
]
