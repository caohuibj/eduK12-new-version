import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('构造式图形矩阵'),
  testType: 'enmr_construction', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '构造式图形矩阵', headlineMetric: 'correct', summaryMetrics: ['correct', 'valid'], showProductIndex: false },
}
