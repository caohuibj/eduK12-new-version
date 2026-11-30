import { buildLearningRunnerEntry } from '../shared/learning-runner-entry'

export const entry = {
  testType: 'stu_study_allocation',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  ...buildLearningRunnerEntry('M04', '自选学习资源分配', ["selectedGainPP","assignedGainPP","selectedPairs","assignedPairs","gainDifferencePP"]),
}
