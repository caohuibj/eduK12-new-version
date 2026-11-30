import { buildSpecialtyRunnerEntry } from '../shared/specialty-runner-entry'

export const entry = {
  testType: 'stu_science_evidence',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildSpecialtyRunnerEntry('科学假设与证据推理', 'designAccuracy'),
}
