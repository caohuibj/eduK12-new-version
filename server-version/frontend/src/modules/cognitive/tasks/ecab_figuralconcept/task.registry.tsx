import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('图形概念归类'),
  testType: 'ecab_figuralconcept', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '图形概念归类', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
