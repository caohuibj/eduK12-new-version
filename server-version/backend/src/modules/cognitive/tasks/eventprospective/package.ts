import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, profiles, qualityDefinitions } from './definitions'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { executionSemantics } from './semantics'
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'eventprospective',
    name: '事件线索前瞻记忆',
    category: 'prospective_memory',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    recommendedForCreate: true,
    executionSemantics,
    randomizationAlgorithmVersion: 'eventprospective-fnv1a-lcg-v1',
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions,
    profileDefinitionVersion: '1.0.0',
    profiles,
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '事件线索前瞻记忆',
      headlineMetric: 'hitRate',
      showProductIndex: false,
      primaryMetrics: ['hitRate', 'falseAlarmRate'],
      secondaryMetrics: Object.keys(metricDefinitions).filter(
        (k) => metricDefinitions[k].role === 'secondary',
      ),
      disclaimer: '描述本次遇到目标时执行意图的表现，尚无本地年龄常模。',
    },
  },
]
