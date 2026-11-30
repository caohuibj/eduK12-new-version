import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('视觉组合'),
  testType: 'ecab_visualassembly', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '视觉组合', headlineMetric: 'numerator', summaryMetrics: ['numerator', 'validItems'], showProductIndex: false },
}
