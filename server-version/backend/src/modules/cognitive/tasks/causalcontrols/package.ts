import type { CognitiveProfile, CognitiveProfileDefinition, RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metric } from '../../task-primitives'
import { metricInfo, rateKeys, countKeys, disclaimer } from './metric-info'
import { profileCounts, orderVersion } from './protocol'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
const profile = (name: CognitiveProfile, minutes: [number, number]): CognitiveProfileDefinition => ({
  profile: name,
  estimatedMinutes: minutes,
  configPatch: { totalTrials: profileCounts[name] },
  reportCaveats: ['本档含' + profileCounts[name] + '个情境。各比例须和实际有效题数一起阅读。'],
})
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'causalcontrols',
    name: '控制变量与因果证据判断',
    category: 'reasoning',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    recommendedForCreate: true,
    configSchema,
    trialSchema,
    score,
    randomizationAlgorithmVersion: orderVersion,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    profileDefinitionVersion: '1.0.0',
    profiles: {
      experience: profile('experience', [4, 7]),
      standard: profile('standard', [7, 12]),
      research: profile('research', [10, 17]),
    },
    metricDefinitionVersion: '1.0.0',
    metricDefinitions: Object.fromEntries(
      Object.entries(metricInfo).map(([k, v]) => [
        k,
        metric(
          k,
          v.label,
          'causalcontrols',
          v.valueUnit,
          'descriptive',
          rateKeys.includes(k) ? 'primary' : 'secondary',
          { description: v.explanation },
        ),
      ]),
    ),
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions: {
      noValid: {
        key: 'noValid',
        label: '缺少可解释作答',
        description: '两阶段均无有效作答。',
      },
      incomplete: {
        key: 'incomplete',
        label: '部分问题跳过',
        description: '仅使用各阶段有作答的有效分母。',
      },
      interrupted: {
        key: 'interrupted',
        label: '情境中断',
        description: '受影响的情境不参与计分。',
      },
    },
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '控制变量与因果证据判断',
      headlineMetric: 'comparisonCount',
      primaryMetrics: rateKeys,
      secondaryMetrics: countKeys,
      showProductIndex: false,
      disclaimer,
    },
    executionSemantics: {
      legacyStatus: 'DRAFT',
      protocol: {
        schemaVersion: 1,
        key: 'causalcontrols/1.0.0/1.0.0',
        version: '1.0.0',
        clock: 'performance',
        randomizationAlgorithmVersion: orderVersion,
        trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }],
        measurementCriticalConfigPaths: ['*'],
      },
      metricCategories: Object.fromEntries(Object.keys(metricInfo).map((k) => [k, 'reasoning'])),
      qualityEffects: { noValid: 'invalid', incomplete: 'limited', interrupted: 'limited' },
    },
  },
]
