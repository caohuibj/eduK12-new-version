import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { executionSemantics } from './semantics'
import { metricDefinitions, primaryKeys } from './definitions'
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'orthographicposition',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    name: '汉字部件位置判断',
    category: 'literacy',
    randomizationAlgorithmVersion: 'orthographicposition-balanced-v1',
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
        reportCaveats: ['8道正式题。当相应题数为0时，该条件正确率或误接纳率留空。先看分母，再比较两种结构。'],
      },
      standard: {
        profile: 'standard',
        estimatedMinutes: [3, 6],
        configPatch: { totalTrials: 16 },
        reportCaveats: [
          '16道正式题。当相应题数为0时，该条件正确率或误接纳率留空。先看分母，再比较两种结构。',
        ],
      },
      research: {
        profile: 'research',
        estimatedMinutes: [4, 8],
        configPatch: { totalTrials: 24 },
        reportCaveats: [
          '24道正式题。当相应题数为0时，该条件正确率或误接纳率留空。先看分母，再比较两种结构。',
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
      title: '汉字部件位置判断',
      headlineMetric: 'validCount',
      primaryMetrics: ['validCount', ...primaryKeys],
      secondaryMetrics: Object.keys(metricDefinitions).filter(
        (k) => !primaryKeys.includes(k) && k !== 'validCount',
      ),
      showProductIndex: false,
      disclaimer:
        '题目只涉及八种部件在常见左右或上下两部件字中的位置。字形学习、阅读经验和视觉辨认都会影响本次记录。',
    },
    recommendedForCreate: true,
  },
]
