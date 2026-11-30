import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  testType: 'stu_matrix_hc',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildReasoningRunnerEntry('高天花板矩阵候选'),
}
