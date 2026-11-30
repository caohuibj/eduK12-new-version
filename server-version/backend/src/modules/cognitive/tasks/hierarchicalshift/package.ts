import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, profiles, qualityDefinitions } from './definitions'
import { scheduleVersion } from './protocol'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'hierarchicalshift',
    name: '整体与局部目标交替搜索',
    category: 'attention_alternation',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    recommendedForCreate: true,
    randomizationAlgorithmVersion: scheduleVersion,
    executionSemantics: {
      protocol: {
        schemaVersion: 1,
        key: 'hierarchicalshift/1.0.0/1.0.0',
        version: '1.0.0',
        clock: 'performance',
        randomizationAlgorithmVersion: scheduleVersion,
        trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }],
        measurementCriticalConfigPaths: ['*'],
      },
      qualityEffects: Object.fromEntries(
        Object.keys(qualityDefinitions).map((k) => [k, k === 'noUsable' ? 'invalid' : 'limited']),
      ),
      metricCategories: Object.fromEntries(
        Object.keys(metricDefinitions).map((k) => [k, 'attention_alternation']),
      ),
      legacyStatus: 'DRAFT',
    },
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions,
    profileDefinitionVersion: '1.0.0',
    profiles,
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '整体与局部目标交替搜索',
      headlineMetric: 'toGlobalCostMs',
      primaryMetrics: ['toGlobalCostMs', 'toLocalCostMs'],
      secondaryMetrics: Object.keys(metricDefinitions).filter(
        (k) => metricDefinitions[k].role === 'secondary',
      ),
      showProductIndex: false,
      disclaimer: '结果描述本次层级转换，尚无分龄常模。',
    },
  },
]
