import type { RegistryEntry, CognitiveProfile, CognitiveProfileDefinition } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { oralConfigSchema, oralTrialSchema } from './schema'
import { scoreOral } from './scorer'
import { profileConfig, orderVersion, type OralConfig, type RawOralTrial } from './protocol'
import { metrics, detailKeys, disclaimer } from './definitions'
const profile = (p: CognitiveProfile): CognitiveProfileDefinition => ({
  profile: p,
  estimatedMinutes: p === 'experience' ? [3, 6] : [5, 10],
  configPatch: profileConfig(p),
  reportCaveats: ['教师现场记录学生真实朗读，题量与主试判断影响结果。'],
})
const entry: RegistryEntry<OralConfig, RawOralTrial> = {
  testType: 'hanziwordreading',
  name: '分年级汉字字词认读',
  category: 'academic_skills',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  recommendedForCreate: false,
  configSchema: oralConfigSchema,
  trialSchema: oralTrialSchema,
  score: scoreOral,
  finalSubmission: fixedCountFinalSubmission('totalTrials'),
  randomizationAlgorithmVersion: orderVersion,
  profileDefinitionVersion: '1.0.0',
  metricDefinitionVersion: '1.0.0',
  qualityDefinitionVersion: '1.0.0',
  reportDefinitionVersion: '3.0.0',
  profiles: { experience: profile('experience'), standard: profile('standard'), research: profile('research') },
  referenceEligibleMetricKeys: [],
  metricDefinitions: metrics,
  qualityDefinitions: {
    noOralResponses: {
      key: 'noOralResponses',
      label: '没有可判的朗读',
      description: '没有一次可辨认的尝试朗读，暂不解释字词正确率。',
    },
    uncertainRatings: {
      key: 'uncertainRatings',
      label: '有读音未能可靠判定',
      description: '无法可靠判定的记录独立保留，排除于可判定分母。',
    },
    previouslyExposed: {
      key: 'previouslyExposed',
      label: '接触过本字表',
      description: '学生可能已熟悉本字表，读音记忆会影响结果。',
    },
  },
  reportDefinition: {
    title: '分年级汉字字词认读',
    showProductIndex: false,
    headlineMetric: 'acceptedRate',
    primaryMetrics: ['acceptedRate', 'countableCount', 'firstCorrectCount'],
    secondaryMetrics: detailKeys,
    disclaimer,
  },
  executionSemantics: {
    legacyStatus: 'DRAFT',
    protocol: {
      schemaVersion: 1,
      key: 'hanziwordreading/1.0.0/1.0.0',
      version: '1.0.0',
      clock: 'performance',
      randomizationAlgorithmVersion: orderVersion,
      trialEnvelopeVersion: 1,
      phases: [{ key: 'test', persists: true, required: true }],
      measurementCriticalConfigPaths: ['*'],
    },
    qualityEffects: { noOralResponses: 'invalid', uncertainRatings: 'limited', previouslyExposed: 'limited' },
    metricCategories: Object.fromEntries(Object.keys(metrics).map((k) => [k, 'academic_skills'])),
  },
}
export const executionEntries = [entry] as unknown as RegistryEntry<unknown, unknown>[]
