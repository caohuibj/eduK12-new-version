import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, qualityDefinitions, profiles, primary } from './definitions'
import { configSchema, trialSchema, type Config, type RecordRow } from './schema'
import { executionSemantics } from './semantics'
import { score } from './score'
export const executionEntries: RegistryEntry<Config, RecordRow>[] = [
  {
    testType: 'dynamicworld',
    name: '动态微世界问题解决',
    category: 'dynamicworld',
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
      title: '动态微世界问题解决',
      headlineMetric: primary[0],
      showProductIndex: false,
      primaryMetrics: primary,
      secondaryMetrics: Object.keys(metricDefinitions).filter((k) => !primary.includes(k)),
      disclaimer:
        '供理解规则的初高中学生试测，阅读理解、工作记忆和探索习惯会影响表现。较少系统不足以评定一般问题解决能力。',
    },
  },
]
