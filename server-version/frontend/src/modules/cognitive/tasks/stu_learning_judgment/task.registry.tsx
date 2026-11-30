import { buildLearningRunnerEntry } from '../shared/learning-runner-entry'

export const entry = {
  testType: 'stu_learning_judgment',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildLearningRunnerEntry('M03', '学习判断与信心校准', ["accuracy","validN","pairs","calibrationBiasPP","brier"]),
}
