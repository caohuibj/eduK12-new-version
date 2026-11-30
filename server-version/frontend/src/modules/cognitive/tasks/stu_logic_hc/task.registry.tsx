import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  testType: 'stu_logic_hc',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildReasoningRunnerEntry('高阶多条件逻辑'),
}
