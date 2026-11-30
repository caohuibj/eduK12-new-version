import { isEmotionIdentity } from './emotion/identity'
import { learningTaskFromIdentity } from './learning/identity'
import { reasoningTaskFromIdentity } from './reasoning/identity'
import { specialtyTaskFromIdentity } from './specialty/identity'

export function isStudentDevelopmentStepIdentity(testType: string, engineVersion: string, scoringVersion: string) {
  return isEmotionIdentity(testType, engineVersion, scoringVersion) || Boolean(learningTaskFromIdentity(testType, engineVersion, scoringVersion)
    ?? reasoningTaskFromIdentity(testType, engineVersion, scoringVersion)
    ?? specialtyTaskFromIdentity(testType, engineVersion, scoringVersion))
}
