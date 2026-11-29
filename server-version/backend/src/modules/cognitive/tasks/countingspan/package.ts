import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, profiles, qualityDefinitions } from './definitions'
import { configSchema, trialSchema, type CountingConfig, type CountingRecord } from './schema'
import { scoreCountingSpan } from './score'
import { executionSemantics } from './semantics'

export const executionEntries: RegistryEntry<CountingConfig, CountingRecord>[] = [{
  testType: 'countingspan', name: '儿童计数广度', category: 'complex_span', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  configSchema, trialSchema, score: scoreCountingSpan, finalSubmission: fixedCountFinalSubmission('totalTrials'),
  recommendedForCreate: true, executionSemantics, randomizationAlgorithmVersion: 'countingspan-fnv1a-lcg-v1',
  metricDefinitionVersion: '1.0.0', metricDefinitions, qualityDefinitionVersion: '1.0.0', qualityDefinitions,
  profileDefinitionVersion: '1.0.0', profiles, referenceEligibleMetricKeys: [], reportDefinitionVersion: '3.0.0',
  reportDefinition: { title: '儿童计数广度', headlineMetric: 'recallPositionAccuracy', showProductIndex: false,
    primaryMetrics: ['recallPositionAccuracy', 'countingAccuracy'],
    secondaryMetrics: Object.keys(metricDefinitions).filter(key => metricDefinitions[key].role === 'secondary'),
    disclaimer: '本次结果描述同时点数和记序的表现。暂未建立本地年龄常模或诊断界值。' },
}]
