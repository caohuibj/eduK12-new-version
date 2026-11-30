import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('一般事实知识'),
  testType: 'ecab_factrecall', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '一般事实知识', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
