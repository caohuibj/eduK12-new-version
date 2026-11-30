import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  ...buildReasoningRunnerEntry('图形矩阵选择'),
  testType: 'enmr_choice', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  reportDefinition: { title: '图形矩阵选择', headlineMetric: 'correct', summaryMetrics: ['correct', 'valid'], showProductIndex: false },
}
