import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('集合关系推理'),
  testType: 'ecab_setrelations', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '集合关系推理', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
