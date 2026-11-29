import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, medianKeys, qualityDefinitions } from './definitions'
import { scheduleVersion } from './protocol'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'

export const executionEntries: RegistryEntry<Config, Trial>[] = [{
  testType: 'choicert', engineVersion: '1.0.0', scoringVersion: '1.0.0', name: '二选／四选反应时', category: 'processing_speed',
  randomizationAlgorithmVersion: scheduleVersion, configSchema, trialSchema, score,
  finalSubmission: fixedCountFinalSubmission('totalTrials'), referenceEligibleMetricKeys: [], recommendedForCreate: true,
  executionSemantics: {
    protocol: { schemaVersion: 1, key: 'choicert/1.0.0/1.0.0', version: '1.0.0', clock: 'performance',
      randomizationAlgorithmVersion: scheduleVersion, trialEnvelopeVersion: 1, phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
    qualityEffects: Object.fromEntries(Object.keys(qualityDefinitions).map(key => [key, key === 'noUsableTrials' ? 'invalid' : 'limited'])),
    metricCategories: Object.fromEntries(Object.keys(metricDefinitions).map(key => [key, 'processing_speed'])), legacyStatus: 'DRAFT',
  },
  profileDefinitionVersion: '1.0.0', profiles: {
    experience: { profile: 'experience', estimatedMinutes: [2,4], configPatch: {totalTrials: 32}, reportCaveats: ['短程每个条件仅16题，个别用时变化容易影响中位数。'] },
    standard: { profile: 'standard', estimatedMinutes: [3,6], configPatch: {totalTrials: 64}, reportCaveats: ['每个条件32题。结果限于本次形状与按键映射。'] },
    research: { profile: 'research', estimatedMinutes: [5,9], configPatch: {totalTrials: 128}, reportCaveats: ['每个条件64题。长程练习和疲劳会影响条件比较。'] },
  }, metricDefinitionVersion: '1.0.0', metricDefinitions, qualityDefinitionVersion: '1.0.0', qualityDefinitions,
  reportDefinitionVersion: '3.0.0', reportDefinition: { title: '二选／四选反应时', headlineMetric: medianKeys[0],
    primaryMetrics: medianKeys, secondaryMetrics: Object.keys(metricDefinitions).filter(key => !medianKeys.includes(key)),
    showProductIndex: false, disclaimer: '所测用时包含形状识别、选择及运动环节，受设备影响。' },
}]
