import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'mot',
    engineVersion: '2.0.0',
    scoringVersion: '2.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    protocolApplicability:
      '自测观看距离与5厘米标尺。10个同形圆在12°视野内以4°/秒运动8秒。提示1秒、遮盖0.5秒、末位选择，按2、3、5目标分层。',
    knownLimitations: [
      '追踪数受校准、屏幕刷新、观看距离及选择方式影响。没有分龄常模，不据此推断最大追踪容量。',
    ],
    evidence: [],
  },
]
