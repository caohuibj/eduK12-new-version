import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { executionSemantics } from './semantics'
import { metricDefinitions, primaryKeys } from './definitions'
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'sceneperspective',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    name: '场景视角选择',
    category: 'visuospatial',
    randomizationAlgorithmVersion: 'sceneperspective-balanced-v1',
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
        configPatch: { totalTrials: 8 },
        reportCaveats: [
          '8道正式题。先看同位置，再看侧面和对面的有效题数与正确率。原位置图误选比例只计算需要改变视角的题。',
        ],
      },
      standard: {
        profile: 'standard',
        estimatedMinutes: [4, 7],
        configPatch: { totalTrials: 16 },
        reportCaveats: [
          '16道正式题。先看同位置，再看侧面和对面的有效题数与正确率。原位置图误选比例只计算需要改变视角的题。',
        ],
      },
      research: {
        profile: 'research',
        estimatedMinutes: [7, 12],
        configPatch: { totalTrials: 32 },
        reportCaveats: [
          '32道正式题。先看同位置，再看侧面和对面的有效题数与正确率。原位置图误选比例只计算需要改变视角的题。',
        ],
      },
    },
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    referenceEligibleMetricKeys: [],
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions: {
      noValid: { key: 'noValid', label: '没有有效作答', description: '没有可核对的正式选择。' },
      incomplete: { key: 'incomplete', label: '部分题目未作答', description: '跳过和中断的题目不算答错。' },
      interrupted: { key: 'interrupted', label: '作答中断', description: '题目呈现后切换窗口，按中断记录。' },
    },
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '场景视角选择',
      headlineMetric: 'validCount',
      primaryMetrics: ['validCount', ...primaryKeys],
      secondaryMetrics: Object.keys(metricDefinitions).filter(
        (k) => !primaryKeys.includes(k) && k !== 'validCount',
      ),
      showProductIndex: false,
      disclaimer:
        '地图理解、三维图形和近大远小的辨认都会影响成绩。数据描述本次三个物体和四个观察位置的任务。',
    },
    recommendedForCreate: true,
  },
]
