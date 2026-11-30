import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('听觉心算'),
  testType: 'ecab_oralarithmetic', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '听觉心算', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
