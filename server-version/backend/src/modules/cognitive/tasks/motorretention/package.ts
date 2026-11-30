import type { RegistryEntry } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { metricDefinitions, qualityDefinitions, profiles, primary } from './definitions'
import { configSchema, trialSchema, type Config, type RecordRow } from './schema'
import { executionSemantics } from './semantics'
import { score } from './score'
export const executionEntries: RegistryEntry<Config, RecordRow>[] = [
  {
    testType: 'motorretention',
    name: '动作序列技能学习与延迟保持',
    category: 'motorretention',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema,
    trialSchema,
    score,
    finalSubmission: fixedCountFinalSubmission('totalTrials'),
    recommendedForCreate: true,
    executionSemantics,
    randomizationAlgorithmVersion: executionSemantics.protocol.randomizationAlgorithmVersion,
    metricDefinitionVersion: '1.0.0',
    metricDefinitions,
    qualityDefinitionVersion: '1.0.0',
    qualityDefinitions,
    profileDefinitionVersion: '1.0.0',
    profiles,
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: '3.0.0',
    reportDefinition: {
      title: '动作序列技能学习与延迟保持',
      headlineMetric: primary[0],
      showProductIndex: false,
      primaryMetrics: primary,
      secondaryMetrics: Object.keys(metricDefinitions).filter((k) => !primary.includes(k)),
      disclaimer:
        '仅支持同一登录学生的独立分配与原浏览器续做。睡眠、手部状态及间隔中的额外练习会影响解释。单访次不输出保持差值。',
    },
  },
]
