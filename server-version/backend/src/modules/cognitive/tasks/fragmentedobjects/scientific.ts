import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'fragmentedobjects',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability: '小学及以上试用，需要能看清线条并给出中文物体名称，可由他人无提示照录。',
    knownLimitations: [
      '物品熟悉度、称呼、文字输入和可见线索都会影响成绩。级别为本题本的有序等级，尚缺儿童试测、常模与诊断效度。',
      '缺少各物体的命名一致性、级别难度和中文地域词表的实测数据。',
    ],
    evidence: [],
  },
]
