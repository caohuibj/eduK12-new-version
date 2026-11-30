import { buildSpecialtyRunnerEntry } from '../shared/specialty-runner-entry'

export const entry = {
  testType: 'stu_emotion_context',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildSpecialtyRunnerEntry('校园情绪理解与情境证据', 'totalAccuracy'),
}
