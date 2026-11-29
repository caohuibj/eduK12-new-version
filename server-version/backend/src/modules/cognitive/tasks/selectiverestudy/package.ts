import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, qualityDefinitions, profiles, primary } from './definitions'
import { configSchema, trialSchema, type Config, type RecordRow } from './schema'
import { executionSemantics } from './semantics'
import { score } from './score'
export const executionEntries: RegistryEntry<Config, RecordRow>[] = [
  {
    testType: 'selectiverestudy',
    name: '限时自选重学',
    category: 'selectiverestudy',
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
      title: '限时自选重学',
      headlineMetric: primary[0],
      showProductIndex: false,
      primaryMetrics: primary,
      secondaryMetrics: Object.keys(metricDefinitions).filter((k) => !primary.includes(k)),
      disclaimer: '材料难度、输入与内容熟悉度可能影响差值。小样本内的收益差不能单独归因于学习策略。',
    },
  },
]
