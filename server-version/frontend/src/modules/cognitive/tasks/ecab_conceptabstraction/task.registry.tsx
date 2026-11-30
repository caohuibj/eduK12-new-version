import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('概念概括'),
  testType: 'ecab_conceptabstraction', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '概念概括', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
