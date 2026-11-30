import { buildReasoningRunnerEntry } from '../shared/reasoning-runner-entry'

export const entry = {
  testType: 'stu_rotation_hc',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildReasoningRunnerEntry('空间旋转'),
}
