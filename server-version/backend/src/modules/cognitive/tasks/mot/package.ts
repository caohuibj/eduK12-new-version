import type { RegistryEntry, CognitiveProfileDefinition } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { score } from './scorer'
import { configSchema, trialSchema } from './schema'
import { algorithm, configFor, type Config, type Trial, type Profile } from './protocol'
import { metricDefinitions, qualityDefinitions, main, detail, flags, disclaimer } from './definitions'
const profiles = Object.fromEntries(
  (['experience', 'standard', 'research'] as Profile[]).map((p) => [
    p,
    {
      profile: p,
      configPatch: configFor(p),
      estimatedMinutes: p === 'experience' ? [3, 6] : p === 'standard' ? [6, 10] : [10, 15],
      reportCaveats: [disclaimer],
    } satisfies CognitiveProfileDefinition,
  ]),
)
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'mot',
    name: '多目标追踪',
    category: 'divided_attention',
    engineVersion: '2.0.0',
    scoringVersion: '2.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    recommendedForCreate: true,
    profiles,
    referenceEligibleMetricKeys: [],
    profileDefinitionVersion: '2.0.0',
    metricDefinitionVersion: '2.0.0',
    qualityDefinitionVersion: '2.0.0',
    reportDefinitionVersion: '3.0.0',
    randomizationAlgorithmVersion: algorithm,
    metricDefinitions,
    qualityDefinitions,
    reportDefinition: {
      title: '多目标追踪',
      headlineMetric: 'trackedRate',
      primaryMetrics: main,
      secondaryMetrics: detail,
      showProductIndex: false,
      disclaimer,
    },
    executionSemantics: {
      legacyStatus: 'DRAFT',
      protocol: {
        schemaVersion: 1,
        key: 'mot/2.0.0/2.0.0',
        version: '2.0.0',
        clock: 'performance',
        randomizationAlgorithmVersion: algorithm,
        trialEnvelopeVersion: 1,
        phases: [{ key: 'test', required: true, persists: true }],
        measurementCriticalConfigPaths: ['*'],
      },
      qualityEffects: Object.fromEntries(flags.map((f) => [f.key, f.effect])),
      metricCategories: Object.fromEntries(
        Object.keys(metricDefinitions).map((k) => [k, 'divided_attention']),
      ),
    },
  },
]
