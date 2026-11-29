import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, qualityDefinitions, profiles, primary } from './definitions'
import { configSchema, trialSchema, type Config, type RecordRow } from './schema'
import { executionSemantics } from './semantics'
import { score } from './score'
export const executionEntries: RegistryEntry<Config, RecordRow>[] = [
  {
    testType: 'revealedpreference',
    name: '奖励组合的显示偏好选择',
    category: 'revealedpreference',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    recommendedForCreate: true,
    executionSemantics,
    randomizationAlgorithmVersion: executionSemantics.protocol.randomizationAlgorithmVersion,
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions,
    profileDefinitionVersion: '1.0.0',
    profiles,
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '奖励组合的显示偏好选择',
      headlineMetric: primary[0],
      showProductIndex: false,
      primaryMetrics: primary,
      secondaryMetrics: Object.keys(metricDefinitions).filter((k) => !primary.includes(k)),
      disclaimer:
        '适用于理解整数价格和预算的学生。有限的虚拟商品、离散单位及偏好稳定假设影响解释；违反次数不能评定个人决策优劣。',
    },
  },
]
