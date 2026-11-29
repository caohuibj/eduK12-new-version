import type { RegistryEntry } from '../../cognitive.types'
import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { profiles, qualityDefinitions, metricDefinitions, primary } from './definitions'
import { configSchema, trialSchema, type SoundConfig, type SoundRecord } from './schema'
import { score } from './score'

const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: {
    schemaVersion: 1,
    key: 'pitchdiscrimination/1.0.0/1.0.0',
    version: '1.0.0',
    clock: 'performance',
    randomizationAlgorithmVersion: 'pitchdiscrimination-lcg-v1',
    trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }],
    measurementCriticalConfigPaths: ['*'],
  },
  metricCategories: Object.fromEntries(Object.keys(metricDefinitions).map((k) => [k, 'auditory_discrimination'])),
  qualityEffects: Object.fromEntries(
    Object.keys(qualityDefinitions).map((k) => [k, k === 'noUsableAnswers' ? 'invalid' : 'limited']),
  ),
  legacyStatus: 'DRAFT',
}
export const executionEntries: RegistryEntry<SoundConfig, SoundRecord>[] = [
  {
    testType: 'pitchdiscrimination',
    name: '纯音频率辨别',
    category: 'auditory_discrimination',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    executionSemantics,
    recommendedForCreate: true,
    randomizationAlgorithmVersion: 'pitchdiscrimination-lcg-v1',
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions,
    profileDefinitionVersion: '1.0.0',
    profiles,
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '纯音频率辨别',
      headlineMetric: primary[0],
      showProductIndex: false,
      primaryMetrics: primary,
      secondaryMetrics: Object.keys(metricDefinitions).filter((k) => !primary.includes(k)),
      disclaimer: '这是固定频差下的正确率。没有自适应测阈、声压校准或儿童听力常模。',
    },
  },
]
