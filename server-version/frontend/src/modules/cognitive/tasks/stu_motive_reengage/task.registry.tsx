import { buildLearningRunnerEntry } from '../shared/learning-runner-entry'

export const entry = {
  testType: 'stu_motive_reengage',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildLearningRunnerEntry('M02', '困难之后的学习再投入', ["errors","validErrorChoices","reengageRate"]),
}
