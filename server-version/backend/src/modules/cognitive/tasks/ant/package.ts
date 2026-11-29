import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { headline, profiles, metricDefinitions, qualityDefinitions } from './definitions'
import { antConfigSchema, antTrialSchema, type AntConfig, type AntTrial } from './schema'
import { scoreAnt } from './score'
import { executionSemantics } from './semantics'
import { comparisons } from './conditions'

export const executionEntries: RegistryEntry<AntConfig, AntTrial>[] = [{
  testType: 'ant', name: '注意网络测验（箭头版）', category: 'attention_networks',
  engineVersion: '2.0.0', scoringVersion: '2.0.0', configSchema: antConfigSchema, trialSchema: antTrialSchema,
  finalSubmission: fixedCountFinalSubmission('totalTrials'), score: scoreAnt, executionSemantics,
  randomizationAlgorithmVersion: executionSemantics.protocol.randomizationAlgorithmVersion,
  profileDefinitionVersion: '2.0.0', profiles, metricDefinitionVersion: '2.0.0', metricDefinitions,
  qualityDefinitionVersion: '2.0.0', qualityDefinitions, referenceEligibleMetricKeys: [],
  reportDefinitionVersion: '3.0.0', reportDefinition: {
    title: '注意网络测验（箭头版）', headlineMetric: headline, showProductIndex: false,
    primaryMetrics: comparisons.map(c => c.key + 'MeanRtDifferenceMs'),
    secondaryMetrics: Object.keys(metricDefinitions).filter(k => metricDefinitions[k].role === 'secondary'),
    disclaimer: '结果描述本次箭头任务，尚无本地年龄常模、临床界值或个体稳定性验证。',
  }, recommendedForCreate: true,
}]
