import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'eventprospective',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability: '适用于能辨认卡片形状和徽记、理解单双数并通过意图规则练习的学龄学生。',
    knownLimitations: [
      '尚缺按年龄分层的试测、重测信度和真实生活任务的效标。',
      '短间隔且线索密集，分类耗时同时受练习、设备和疲劳影响。',
    ],
  },
]
