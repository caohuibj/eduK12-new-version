import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'tonedelaymatch',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability:
      '适合能辨认同音和异音、理解安静等待的学龄学生。先做短间隔题，每8题可以休息。须在安静环境戴耳机、确认试听、通过四题练习。',
    knownLimitations: [
      '本次是单个音高的短时匹配。未测多项目容量，没有年龄常模或诊断界值。',
      '没有个体声压校准、已验证儿童年龄分界或重测信度。答题结果受注意力、设备、环境和对规则的理解影响。',
    ],
  },
]
