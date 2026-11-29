import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'rhythmtapping',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability: '能阅读中文提示、理解示例并通过练习的学龄学生。',
    knownLimitations: ['音频系统与键盘延迟会影响同步误差。当前仅有软件时钟证据，尚待目标设备实测与儿童试做。'],
  },
]
