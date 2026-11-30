import { buildLearningRunnerEntry } from '../shared/learning-runner-entry'

export const entry = {
  testType: 'stu_challenge_choice',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildLearningRunnerEntry('M01', '学习挑战与努力选择', ["hardChoiceRate","validChoices","easyExecutionRate","hardExecutionRate"]),
}
