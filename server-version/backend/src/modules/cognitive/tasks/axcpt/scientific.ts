import type { CognitiveGovernanceV1 } from '../../onboarding/governance'
export const scientificGovernance: CognitiveGovernanceV1[] = [
  {
    schemaVersion: 1,
    testType: 'axcpt',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    declaredMaturity: 'PILOT',
    claimScope: null,
    evidence: [],
    protocolApplicability:
      '适用于能区分大写拉丁字母并通过所有四种练习组合的学龄学生。幼儿常用的图像版与本字母任务不同。',
    knownLimitations: [
      '阅读字母的熟悉度、反应速度、练习和罕见条件样本影响比例。不能根据一次表现断定个人控制策略、诊断或人群排序。',
    ],
  },
]
