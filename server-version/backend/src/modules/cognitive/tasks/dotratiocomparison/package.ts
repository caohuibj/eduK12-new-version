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
    testType: 'dotratiocomparison',
    name: '双点阵数量比辨别',
    category: 'numeracy',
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
          'dotratiocomparison',
          i.valueUnit,
          'descriptive',
          primaryKeys.includes(k) ? 'primary' : 'secondary',
          { description: i.explanation },
        ),
      ]),
    ),
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions: {
      noChoices: {
        key: 'noChoices',
        label: '合格呈现均未选择',
        description: '没有任何可解释的左右选择，只保留呈现和未答等过程记录。',
      },
      noValid: { key: 'noValid', label: '无可解释呈现', description: '没有满足呈现和作答前提的正式题。' },
      excluded: {
        key: 'excluded',
        label: '部分试题排除',
        description: '中断、抢答、曝光或刷新异常单独计数。',
      },
      omissions: {
        key: 'omissions',
        label: '有未及时作答',
        description: '完整曝光后未在四秒内作答，保留在有效分母。',
      },
    },
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '双点阵数量比辨别',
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
        key: 'dotratiocomparison/1.0.0/1.0.0',
        version: '1.0.0',
        clock: 'performance',
        randomizationAlgorithmVersion: algorithm,
        trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }],
        measurementCriticalConfigPaths: ['*'],
      },
      metricCategories: Object.fromEntries(Object.keys(metricInfo).map((k) => [k, 'numeracy'])),
      qualityEffects: { noChoices: 'limited', noValid: 'invalid', excluded: 'limited', omissions: 'limited' },
    },
  },
]
