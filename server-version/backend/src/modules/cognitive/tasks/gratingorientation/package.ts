import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, qualityDefinitions, profiles, primary } from './definitions'
import { configSchema, trialSchema, type Config, type RecordRow } from './schema'
import { executionSemantics } from './semantics'
import { score } from './score'
export const executionEntries: RegistryEntry<Config, RecordRow>[] = [
  {
    testType: 'gratingorientation',
    name: '指腹光栅方向辨别',
    category: 'gratingorientation',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    recommendedForCreate: false,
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
      title: '指腹光栅方向辨别',
      headlineMetric: primary[0],
      showProductIndex: false,
      primaryMetrics: primary,
      secondaryMetrics: Object.keys(metricDefinitions).filter((k) => !primary.includes(k)),
      disclaimer: '三档离散宽度只能夹定辨别阈值。皮肤状况、接触力和猜测会影响结果。',
    },
  },
]
