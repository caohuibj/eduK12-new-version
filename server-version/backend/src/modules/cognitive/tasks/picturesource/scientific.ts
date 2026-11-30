import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'picturesource',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability: '能阅读中文提示、理解示例并通过练习的学龄学生。',
    knownLimitations: [
      '熟悉度、先做过相同图库的其他任务和正确认出旧图的数量会影响结果。适用于能看清线图并理解册名的学生。',
    ],
  },
]
