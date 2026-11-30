import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'pitchdiscrimination',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability:
      '适合能听清两声、能在示例中理解高低与先后的学龄学生。正式每12题可以休息。须在安静环境戴耳机、确认试听、通过四题练习。',
    knownLimitations: [
      '这是固定频差下的正确率。没有自适应测阈、声压校准或儿童听力常模。',
      '没有个体声压校准、已验证儿童年龄分界或重测信度。答题结果受注意力、设备、环境和对规则的理解影响。',
    ],
  },
]
