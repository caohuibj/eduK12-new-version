import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { executionSemantics } from './semantics'
import { metricDefinitions, primaryKeys } from './definitions'
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'repetitionpriming',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    name: '知觉重复启动',
    category: 'learning',
    randomizationAlgorithmVersion: 'rp-matched-list-v1',
    configSchema,
    trialSchema,
    score,
    executionSemantics,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    profileDefinitionVersion: '1.0.0',
    profiles: {
      experience: {
        profile: 'experience',
        estimatedMinutes: [2, 4],
        configPatch: {
          totalTrials: 12,
        },
        reportCaveats: ['完整图4张、碎片图8张，按完整材料对解读。'],
      },
      standard: {
        profile: 'standard',
        estimatedMinutes: [4, 7],
        configPatch: {
          totalTrials: 24,
        },
        reportCaveats: ['完整图8张、碎片图16张，按完整材料对解读。'],
      },
      research: {
        profile: 'research',
        estimatedMinutes: [6, 10],
        configPatch: {
          totalTrials: 36,
        },
        reportCaveats: ['完整图12张、碎片图24张，按完整材料对解读。'],
      },
    },
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    referenceEligibleMetricKeys: [],
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions: {
      noPairs: {
        key: 'noPairs',
        label: '没有完整匹配对',
        description: '没有可比较的已见与未见物品对。',
      },
      incomplete: {
        key: 'incomplete',
        label: '部分配对未完成',
        description: '有效匹配对少于计划对数，应连同分母阅读。',
      },
      exposureLoss: {
        key: 'exposureLoss',
        label: '部分整图暴露不足',
        description: '中断、异常显示时长或未完成观看判断的整图从已见条件排除。',
      },
      interrupted: {
        key: 'interrupted',
        label: '出现中断',
        description: '切换窗口或显示出现明显停顿后，该项作废。',
      },
    },
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '知觉重复启动',
      headlineMetric: 'pairedCount',
      primaryMetrics: ['pairedCount', ...primaryKeys],
      secondaryMetrics: Object.keys(metricDefinitions).filter(
        (k) => !primaryKeys.includes(k) && k !== 'pairedCount',
      ),
      showProductIndex: false,
      disclaimer:
        '阅读名称、物品熟悉度、刻意回忆、答题策略及偶然猜测均可能影响差值。小题量的一次测量不能代表稳定能力。',
    },
    recommendedForCreate: true,
  },
]
