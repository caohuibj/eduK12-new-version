import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { executionSemantics } from './semantics'
import { metricDefinitions, primaryKeys } from './definitions'
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'fragmentedobjects',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    name: '不完整物体辨认',
    category: 'perception',
    randomizationAlgorithmVersion: 'fragmentedobjects-balanced-v1',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    executionSemantics,
    profileDefinitionVersion: '1.0.0',
    profiles: {
      experience: {
        profile: 'experience',
        estimatedMinutes: [2, 4],
        configPatch: { totalTrials: 6 },
        reportCaveats: [
          '6张正式图。先看补全图认出了几张，再读首次认出的级别。结合另外一组整图的命名情况理解结果。',
        ],
      },
      standard: {
        profile: 'standard',
        estimatedMinutes: [4, 7],
        configPatch: { totalTrials: 12 },
        reportCaveats: [
          '12张正式图。先看补全图认出了几张，再读首次认出的级别。结合另外一组整图的命名情况理解结果。',
        ],
      },
      research: {
        profile: 'research',
        estimatedMinutes: [7, 12],
        configPatch: { totalTrials: 18 },
        reportCaveats: [
          '18张正式图。先看补全图认出了几张，再读首次认出的级别。结合另外一组整图的命名情况理解结果。',
        ],
      },
    },
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    referenceEligibleMetricKeys: [],
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions: {
      noValid: { key: 'noValid', label: '没有有效作答', description: '没有完成可计分的物体命名。' },
      incomplete: {
        key: 'incomplete',
        label: '有图未完整作答',
        description: '跳过或切换窗口的图不计入指标。',
      },
      interrupted: { key: 'interrupted', label: '观察中断', description: '观察图像时切换窗口，本图排除。' },
      missingBaseline: {
        key: 'missingBaseline',
        label: '独立整图缺少有效作答',
        description: '独立整图没有有效题，无法对照命名表现。',
      },
    },
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '不完整物体辨认',
      headlineMetric: 'validCount',
      primaryMetrics: ['validCount', ...primaryKeys],
      secondaryMetrics: Object.keys(metricDefinitions).filter(
        (k) => !primaryKeys.includes(k) && k !== 'validCount',
      ),
      showProductIndex: false,
      disclaimer:
        '物品熟悉度、称呼、文字输入和可见线索都会影响成绩。级别为本题本的有序等级，尚缺儿童试测、常模与诊断效度。',
    },
    recommendedForCreate: true,
  },
]
