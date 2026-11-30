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
    testType: 'beliefaccess',
    name: '错误信念与知识可及性',
    category: 'social_cognition',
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
          'beliefaccess',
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
        description: '没有一题同时满足两项控制通过且观点已作答。',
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
      controlsLimited: {
        key: 'controlsLimited',
        label: '部分控制未通过',
        description: '该情境无法解释，观点表现仅限通过两项控制的情境。',
      },
    },
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '错误信念与知识可及性',
      headlineMetric: 'controlledCount',
      primaryMetrics: rateKeys,
      secondaryMetrics: countKeys,
      showProductIndex: false,
      disclaimer,
    },
    executionSemantics: {
      legacyStatus: 'DRAFT',
      protocol: {
        schemaVersion: 1,
        key: 'beliefaccess/1.0.0/1.0.0',
        version: '1.0.0',
        clock: 'performance',
        randomizationAlgorithmVersion: orderVersion,
        trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }],
        measurementCriticalConfigPaths: ['*'],
      },
      metricCategories: Object.fromEntries(Object.keys(metricInfo).map((k) => [k, 'social_cognition'])),
      qualityEffects: {
        noValid: 'invalid',
        incomplete: 'limited',
        interrupted: 'limited',
        controlsLimited: 'limited',
      },
    },
  },
]
