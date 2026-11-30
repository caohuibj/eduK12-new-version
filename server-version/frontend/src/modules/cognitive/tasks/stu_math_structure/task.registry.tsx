import { buildSpecialtyRunnerEntry } from '../shared/specialty-runner-entry'

export const entry = {
  testType: 'stu_math_structure',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildSpecialtyRunnerEntry('数学结构发现与证明', 'submittedN'),
}
