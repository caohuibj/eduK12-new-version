import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'dotratiocomparison',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '小学儿童试用，能区分左右两组点并理解消失后选择的规则。',
    knownLimitations: [
      '屏幕刷新、对比度、观察距离及视觉空间策略影响表现。',
      '本地儿童试测、跨设备等值与年龄常模尚待完成。',
    ],
    evidence: [],
  },
]
