import type { CognitiveProfile, CognitiveProfileDefinition, RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metric } from '../../task-primitives'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { metricInfo, primaryKeys, disclaimer } from './metric-info'
import { trialCounts, algorithm } from './protocol'
const profile = (key: CognitiveProfile, estimatedMinutes: [number, number]): CognitiveProfileDefinition => ({
  profile: key,
  estimatedMinutes,
  configPatch: { totalTrials: trialCounts[key] },
  reportCaveats: ['本档正式' + trialCounts[key] + '题，请结合各项有效分母和实际施测条件解释。'],
})
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'factrecall',
    name: '一般事实线索回忆',
    category: 'semantic_memory',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    recommendedForCreate: true,
    configSchema,
    trialSchema,
    score,
    randomizationAlgorithmVersion: algorithm,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    profileDefinitionVersion: '1.0.0',
    profiles: {
      experience: profile('experience', [2, 5]),
      standard: profile('standard', [4, 8]),
      research: profile('research', [6, 12]),
    },
    metricDefinitionVersion: '1.0.0',
    metricDefinitions: Object.fromEntries(
      Object.entries(metricInfo).map(([k, i]) => [
        k,
        metric(
          k,
          i.label,
          'factrecall',
          i.valueUnit,
          'descriptive',
          primaryKeys.includes(k) ? 'primary' : 'secondary',
          { description: i.explanation },
        ),
      ]),
    ),
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions: {
      noValid: { key: 'noValid', label: '无有效题', description: '所有正式题均因切窗而排除。' },
      interrupted: { key: 'interrupted', label: '部分题受中断', description: '从计分中排除中断题。' },
      noLatency: {
        key: 'noLatency',
        label: '没有匹配正确的作答',
        description: '无法描述匹配正确答案的自报提取潜伏时。',
      },
    },
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '一般事实线索回忆',
      headlineMetric: 'validCount',
      primaryMetrics: primaryKeys,
      secondaryMetrics: Object.keys(metricInfo).filter((k) => !primaryKeys.includes(k)),
      showProductIndex: false,
      disclaimer,
    },
    executionSemantics: {
      legacyStatus: 'DRAFT',
      protocol: {
        schemaVersion: 1,
        key: 'factrecall/1.0.0/1.0.0',
        version: '1.0.0',
        clock: 'performance',
        randomizationAlgorithmVersion: algorithm,
        trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }],
        measurementCriticalConfigPaths: ['*'],
      },
      metricCategories: Object.fromEntries(Object.keys(metricInfo).map((k) => [k, 'semantic_memory'])),
      qualityEffects: { noValid: 'invalid', interrupted: 'limited', noLatency: 'limited' },
    },
  },
]
