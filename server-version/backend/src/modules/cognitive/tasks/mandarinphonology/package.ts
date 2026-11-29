import type { CognitiveProfile, CognitiveProfileDefinition, RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metric } from '../../task-primitives'
import { metricInfo, countKeys, rateKeys } from './metric-info'
import { configSchema, trialSchema, type Config, type Trial } from './schema'
import { score } from './scorer'
import { executionSemantics } from './semantics'
const profile = (
  name: CognitiveProfile,
  totalTrials: number,
  estimatedMinutes: [number, number],
): CognitiveProfileDefinition => ({
  profile: name,
  estimatedMinutes,
  configPatch: { totalTrials },
  reportCaveats: [totalTrials + '道正式题，声母、韵母与声调各占三分之一。各项结果请连同有效题数阅读。'],
})
export const executionEntries: RegistryEntry<Config, Trial>[] = [
  {
    testType: 'mandarinphonology',
    name: '普通话音韵意识',
    category: 'language',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    randomizationAlgorithmVersion: 'mandarin-oddity-block9-v1',
    configSchema,
    trialSchema,
    score,
    executionSemantics,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    profileDefinitionVersion: '1.0.0',
    profiles: {
      experience: profile('experience', 9, [3, 5]),
      standard: profile('standard', 18, [5, 8]),
      research: profile('research', 27, [7, 11]),
    },
    metricDefinitionVersion: '1.0.0',
    metricDefinitions: Object.fromEntries(
      Object.entries(metricInfo).map(([key, m]) => [
        key,
        metric(
          key,
          m.label,
          'mandarin_phonological_awareness',
          m.valueUnit,
          'descriptive',
          rateKeys.includes(key) ? 'primary' : 'secondary',
          { description: m.explanation },
        ),
      ]),
    ),
    referenceEligibleMetricKeys: [],
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions: {
      noValid: { key: 'noValid', label: '没有有效作答', description: '没有完整听完并作答的题目。' },
      incomplete: { key: 'incomplete', label: '部分题目缺少回答', description: '各项按实际有效题数计算。' },
      interrupted: {
        key: 'interrupted',
        label: '听辨中断',
        description: '切换窗口时中断的正式题不进入正确率。',
      },
      unclear: { key: 'unclear', label: '声音未听清', description: '未听清或无法播放的题目不计为答错。' },
    },
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '普通话音韵意识',
      headlineMetric: 'validCount',
      primaryMetrics: ['validCount', ...rateKeys],
      secondaryMetrics: [...countKeys, 'replayCount'],
      showProductIndex: false,
      disclaimer: '这里只描述本次普通话听辨。家庭语言、拼音教学和播放条件均可能影响记录。',
    },
    recommendedForCreate: true,
  },
]
