import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'rotationadapt',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability: '能阅读中文提示、理解示例并通过练习的学龄学生。',
    knownLimitations: [
      '只适用遮挡手部的鼠标或数位笔装置。浏览器轨迹为归一化操作区坐标，尚待目标装置误差与重复性校准。',
    ],
  },
]
