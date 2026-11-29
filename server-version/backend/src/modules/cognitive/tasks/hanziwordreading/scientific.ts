import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'hanziwordreading',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability:
      '分年级简体字词、无时限口头认读，由现场教师核对事先规定的普通话读音。参照 doi:10.1007/s11145-024-10552-5 的口头课堂字词范式。',
    knownLimitations: [
      '本项目原创选编及自纠规则尚未验证评分者一致性、重测信度与A/B等值。',
      '没有保留音频，不能事后重新听辨。普通话接触与现场环境影响判断。',
    ],
    evidence: [],
  },
]
