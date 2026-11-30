import { buildSpecialtyRunnerEntry } from '../shared/specialty-runner-entry'

export const entry = {
  testType: 'stu_gifted_dynamic',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildSpecialtyRunnerEntry('新规则习得与结构迁移', 'preAccuracy'),
}
