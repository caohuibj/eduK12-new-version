import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('图形平衡'),
  testType: 'ecab_figuralbalance', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '图形平衡', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
