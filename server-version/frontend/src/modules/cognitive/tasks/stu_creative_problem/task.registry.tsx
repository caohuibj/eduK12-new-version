import { buildSpecialtyRunnerEntry } from '../shared/specialty-runner-entry'

export const entry = {
  testType: 'stu_creative_problem',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildSpecialtyRunnerEntry('创造性问题解决', 'submittedN'),
}
