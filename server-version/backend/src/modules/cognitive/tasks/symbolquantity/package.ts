import type { RegistryEntry } from '../../cognitive.types'
import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { profiles, qualityDefinitions, metricDefinitions } from './definitions'
import { configSchema, trialSchema, type QuantityConfig, type QuantityRecord } from './schema'
import { scoreSymbolQuantity } from './score'

const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: { schemaVersion:1, key:'symbolquantity/1.0.0/1.0.0', version:'1.0.0', clock:'performance',
    randomizationAlgorithmVersion:'quantity-fnv1a-lcg-v1', trialEnvelopeVersion:1, phases:[{key:'test',persists:true,required:true}], measurementCriticalConfigPaths:['*'] },
  metricCategories:Object.fromEntries(Object.keys(metricDefinitions).map(k => [k,'symbol_quantity_mapping'])),
  qualityEffects:Object.fromEntries(Object.keys(qualityDefinitions).map(k => [k,k === 'noUsableAnswers' ? 'invalid' : 'limited'])), legacyStatus:'DRAFT',
}
export const executionEntries: RegistryEntry<QuantityConfig,QuantityRecord>[] = [{
  testType:'symbolquantity', name:'数字与点阵双向匹配', category:'symbol_quantity_mapping', engineVersion:'1.0.0', scoringVersion:'1.0.0',
  configSchema, trialSchema, score:scoreSymbolQuantity, finalSubmission:fixedCountFinalSubmission('totalTrials'), executionSemantics,
  recommendedForCreate:true, randomizationAlgorithmVersion:'quantity-fnv1a-lcg-v1', metricDefinitionVersion:'1.0.0', metricDefinitions,
  qualityDefinitionVersion:'1.0.0', qualityDefinitions, profileDefinitionVersion:'1.0.0', profiles, referenceEligibleMetricKeys:[],
  reportDefinitionVersion:'3.0.0', reportDefinition:{ title:'数字与点阵双向匹配', headlineMetric:'numberToDotsAccuracy', showProductIndex:false,
    primaryMetrics:['numberToDotsAccuracy','dotsToNumberAccuracy'], secondaryMetrics:Object.keys(metricDefinitions).filter(k => metricDefinitions[k].role === 'secondary'),
    disclaimer:'只描述本次2至9的精确数量匹配，未建立本地年龄常模或筛查界值。' },
}]
