import { getSchoolMathLearningType } from '../math-learning-support/learning-identity'
import { getMathCoreType } from '../math-learning-support/core-identity'
import { learningTaskFromIdentity } from './learning/identity'
import { reasoningTaskFromIdentity } from './reasoning/identity'

export function isStudentDevelopmentStepIdentity(testType: string, engineVersion: string, scoringVersion: string) {
  return Boolean(learningTaskFromIdentity(testType, engineVersion, scoringVersion)
    ?? reasoningTaskFromIdentity(testType, engineVersion, scoringVersion))
}

export function isSchoolControlledStepIdentity(testType: string, engineVersion: string, scoringVersion: string) {
  return isStudentDevelopmentStepIdentity(testType, engineVersion, scoringVersion)
    || Boolean(getMathCoreType(testType, engineVersion, scoringVersion))
    || Boolean(getSchoolMathLearningType(testType, engineVersion, scoringVersion))
}
