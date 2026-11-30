import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('空间构造'),
  testType: 'ecab_patternconstruction', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '空间构造', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
