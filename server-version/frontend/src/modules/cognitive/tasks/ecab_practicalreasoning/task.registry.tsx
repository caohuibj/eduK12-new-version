import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('实际情境解释'),
  testType: 'ecab_practicalreasoning', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '实际情境解释', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
