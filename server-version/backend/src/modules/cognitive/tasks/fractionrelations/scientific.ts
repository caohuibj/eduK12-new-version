import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [{
  schemaVersion: 1, testType: 'fractionrelations', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  declaredMaturity: 'PILOT', claimScope: null, evidence: [],
  protocolApplicability: '适用于已学真分数大小比较及等值分数、能读出分子分母并通过练习的学生。以实际课程进度确认是否适合参加。',
  knownLimitations: ['仅涉及同一整体的正真分数，自定步速。数值距离、通分熟练度、教学经验和答题策略均可影响表现。',
    '任务按分量线索与正确答案的关系分题，但个人具体解题策略需另有过程证据。尚无本地分龄常模、重测信度或筛查效度。'],
}]
