import { executionSemantics } from './semantics'
import type { RegistryEntry } from '../../cognitive.types'
import { trailmakingConfigSchema } from '../../schemas/trailmaking.config'
import { trailmakingTrialSchema, unguidedTrailTrialSchema } from '../../schemas/trailmaking.trial'
import { scoreTrailmakingV1 } from '../../scoring/trailmaking.v1'
import { trailmakingTaskCountFinalSubmission } from '../../v2/final-submission-budget'
import { trailmakingRegistryMeta } from './definitions'

const trailmakingFinalSubmission = trailmakingTaskCountFinalSubmission()

export const executionEntries = [
  {
    testType: 'trailmaking',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configSchema: trailmakingConfigSchema,
    trialSchema: trailmakingTrialSchema,
    finalSubmission: trailmakingFinalSubmission,
    score: scoreTrailmakingV1,
    ...trailmakingRegistryMeta,
    recommendedForCreate: false,
  },
  {
    testType: 'trailmaking',
    engineVersion: '1.1.0',
    scoringVersion: '1.1.0',
    configSchema: trailmakingConfigSchema,
    trialSchema: unguidedTrailTrialSchema,
    finalSubmission: trailmakingFinalSubmission,
    score: (input: Parameters<typeof scoreTrailmakingV1>[0]) => scoreTrailmakingV1(input, true),
    ...trailmakingRegistryMeta,
    metricDefinitionVersion: '1.1.0',
    qualityDefinitionVersion: '1.1.0',
    reportDefinitionVersion: '1.1.0',
    metricDefinitions: {
      ...trailmakingRegistryMeta.metricDefinitions,
      setShiftCostMs: {
        ...trailmakingRegistryMeta.metricDefinitions.setShiftCostMs,
        description: 'A、B 各有至少八成有效步骤时，计算两段平均正确步骤用时之差。',
      },
    },
    qualityDefinitions: {
      ...trailmakingRegistryMeta.qualityDefinitions,
      timeLimitReached: {
        key: 'timeLimitReached',
        label: '步骤超时',
        description: '至少一步到达作答时限仍未完成。',
      },
      interrupted: { key: 'interrupted', label: '页面中断', description: '至少一步发生窗口失焦或切换页面。' },
    },
    reportDefinition: { ...trailmakingRegistryMeta.reportDefinition, showProductIndex: false },
  },
].map((entry, index) => ({
  ...entry,
  executionSemantics: executionSemantics[index],
})) as unknown as RegistryEntry<unknown, unknown>[]
