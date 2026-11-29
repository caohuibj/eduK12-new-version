import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'rapidnaming',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability: '能阅读中文提示、理解示例并通过练习的学龄学生。',
    knownLimitations: [
      '操作采用主试计时，保留每格核对结果。口语熟悉度、构音、视觉扫描与按键反应影响结果。没有录制学生声音，需实测计时和观察者一致性。',
    ],
  },
]
