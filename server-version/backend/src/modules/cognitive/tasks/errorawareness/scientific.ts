import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'errorawareness',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability: '适用于能分辨左右方向、理解中央目标与练习规则且能稳定操作按键的学龄学生。',
    knownLimitations: [
      '错误发生率、对按键的熟悉程度及倾向报告错误的程度影响结果。试测显示下限为每类4次机会，尚待儿童分龄试测及信度研究。',
    ],
  },
]
