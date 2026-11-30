import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('表达性词汇'),
  testType: 'ecab_expressivevocabulary', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '表达性词汇', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
