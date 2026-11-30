import type { RegistryEntry, CognitiveProfileDefinition } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { score } from './scorer'
import { configSchema, trialSchema } from './schema'
import { algorithm, configFor, type Config, type Block, type Profile } from './protocol'
import { metricDefinitions, qualityDefinitions, main, detail, flags, disclaimer } from './definitions'
const profiles = Object.fromEntries(
  (['experience', 'research'] as Profile[]).map((p) => [
    p,
    {
      profile: p,
      configPatch: configFor(p),
      estimatedMinutes: p === 'experience' ? [2, 4] : [5, 7],
      reportCaveats: [disclaimer],
    } satisfies CognitiveProfileDefinition,
  ]),
)
export const executionEntries: RegistryEntry<Config, Block>[] = [
  {
    testType: 'gradcpt',
    name: '渐变持续操作',
    category: 'sustained_attention',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    recommendedForCreate: true,
    profiles,
    referenceEligibleMetricKeys: [],
    profileDefinitionVersion: '1.0.0',
    metricDefinitionVersion: '1.0.0',
    qualityDefinitionVersion: '1.0.0',
    reportDefinitionVersion: '3.0.0',
    randomizationAlgorithmVersion: algorithm,
    metricDefinitions,
    qualityDefinitions,
    reportDefinition: {
      title: '渐变持续操作',
      headlineMetric: 'omissionRate',
      primaryMetrics: main,
      secondaryMetrics: detail,
      showProductIndex: false,
      disclaimer,
    },
    executionSemantics: {
      legacyStatus: 'DRAFT',
      protocol: {
        schemaVersion: 1,
        key: 'gradcpt/1.0.0/1.0.0',
        version: '1.0.0',
        clock: 'performance',
        randomizationAlgorithmVersion: algorithm,
        trialEnvelopeVersion: 1,
        phases: [{ key: 'test', required: true, persists: true }],
        measurementCriticalConfigPaths: ['*'],
      },
      qualityEffects: Object.fromEntries(flags.map((f) => [f.key, f.effect])),
      metricCategories: Object.fromEntries(
        Object.keys(metricDefinitions).map((k) => [k, 'sustained_attention']),
      ),
    },
  },
]
