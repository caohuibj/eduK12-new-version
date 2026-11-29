import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, qualityDefinitions, profiles } from './definitions'
import { configSchema, trialSchema, type FractionConfig, type FractionRecord } from './schema'
import { scoreFractionRelations } from './score'
import { executionSemantics } from './semantics'

export const executionEntries: RegistryEntry<FractionConfig, FractionRecord>[] = [{
  testType: 'fractionrelations', name: '分数大小与等值关系', category: 'fraction_relations', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  configSchema, trialSchema, score: scoreFractionRelations, finalSubmission: fixedCountFinalSubmission('totalTrials'),
  recommendedForCreate: true, executionSemantics, randomizationAlgorithmVersion: 'fractionrelations-balanced-v1',
  metricDefinitionVersion: '1.0.0', metricDefinitions, qualityDefinitionVersion: '1.0.0', qualityDefinitions,
  profileDefinitionVersion: '1.0.0', profiles, referenceEligibleMetricKeys: [], reportDefinitionVersion: '3.0.0',
  reportDefinition: { title: '分数大小与等值关系', headlineMetric: 'magnitudeAccuracy', showProductIndex: false,
    primaryMetrics: ['magnitudeAccuracy', 'equivalenceAccuracy'],
    secondaryMetrics: Object.keys(metricDefinitions).filter(key => metricDefinitions[key].role === 'secondary'),
    disclaimer: '结果描述本次真分数比较。当前版本尚无同龄常模、诊断界值或单次策略识别证据。' },
}]
