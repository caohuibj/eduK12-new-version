import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('矩阵规则推理'),
  testType: 'ecab_matrix', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '矩阵规则推理', headlineMetric: 'correct', summaryMetrics: ['correct', 'valid'], showProductIndex: false },
}
