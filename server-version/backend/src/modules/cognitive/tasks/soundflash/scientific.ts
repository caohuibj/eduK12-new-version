import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'soundflash',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability: '能阅读中文提示、理解示例并通过练习的学龄学生。',
    knownLimitations: [
      '浏览器记录的软件时间不等于物理声光起点，各条件机会数少。实体扬声器及显示器时差、听视敏度和年龄均会影响结果。',
    ],
  },
]
