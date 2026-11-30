import { z } from 'zod'
import type { RegistryEntry } from '../cognitive/cognitive.types'
import type { CognitiveLibraryCatalogEntry } from '../cognitive/library/catalog-contract'
import type { CognitiveGovernanceV1 } from '../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../cognitive/participant-presentation.types'
import type { CognitiveSeed } from '../cognitive/task-seed.types'
import { metric } from '../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { formSchema } from './catalog'
import { mathLearningBand, mathLearningConfigSchema, mathLearningConfigVersion, mathLearningMaterialSha256,
  mathLearningTranscriptKind, mathLearningVersion, type MathLearningConfig } from './learning-identity'
import { bindMathLearningMaterial } from './learning-materials'
import { mathReengageStateSchema, scoreMathReengagement } from './reengage-steps'

const testType = 'ml_math_reengage'
const name = '数学错误后的继续尝试'
const summary = '观察在出现真实错误后，参与者怎样选择下一步。'
const limitation = '结果描述这次活动中的选择和材料。可结合其他学习记录理解。'
const taxonomy = '07.07'
const versions = { engineVersion: mathLearningVersion, scoringVersion: mathLearningVersion }
const profiles = ['standard', 'research'] as const
const measures = [
  ['errorOpportunities', '真实错误机会', 'count', '仅计首次有效作答且答错的题目。'],
  ['reengaged', '选择继续次数', 'count', '选择再试或先看一步提示。'],
  ['hintChosen', '选择提示次数', 'count', '在真实错误后选择先看一步提示。'],
  ['reengageRate', '选择继续的比例', 'ratio', '有至少三次真实错误机会时计算。'],
  ['validRetryResponses', '有效重试次数', 'count', '重试中实际提交选项的次数。'],
  ['retryCorrect', '重试答对次数', 'count', '独立记录重试中答案正确的次数。'],
  ['retryAccuracy', '重试正确的比例', 'ratio', '有至少三次有效重试时计算。'],
  ['firstValid', '首次有效作答', 'count', '正式题首次实际提交选项的次数。'],
  ['firstCorrect', '首次答对题数', 'count', '首次有效作答中答对的次数。'],
  ['planned', '计划正式题数', 'count', '本次固定材料的正式题数。'],
] as const
const primary = ['errorOpportunities', 'reengaged', 'reengageRate', 'retryAccuracy']
const transcriptSchema = z.object({
  kind: z.literal(mathLearningTranscriptKind), taskId: z.string().min(1),
  state: mathReengageStateSchema.extend({ phase: z.literal('finished'), endReason: mathReengageStateSchema.shape.endReason.unwrap() }),
}).strict()

export const mathReengageExecution: RegistryEntry<MathLearningConfig, z.infer<typeof transcriptSchema>> = {
  testType, name, category: testType, ...versions, configSchema: mathLearningConfigSchema, trialSchema: transcriptSchema,
  randomizationAlgorithmVersion: 'fixed-math-support-v1', recommendedForCreate: false,
  executionSemantics: {
    protocol: { schemaVersion: 1, key: [testType, mathLearningVersion, mathLearningVersion].join('/'), version: mathLearningVersion,
      clock: 'performance', randomizationAlgorithmVersion: 'fixed-math-support-v1', trialEnvelopeVersion: 1,
      phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
    metricCategories: Object.fromEntries(measures.map(([key]) => [key, testType])),
    qualityEffects: { noObservation: 'invalid', limited: 'limited' }, legacyStatus: 'DRAFT',
  },
  finalSubmission: { maxTrials: () => 1 },
  score({ config, trials }) {
    const { material, bindingHash } = bindMathLearningMaterial(testType, config)
    const [raw] = trials
    if (material.test_type !== testType || trials.length > 1 || (raw && (raw.trialIndex !== 0
      || raw.payload.taskId !== material.module_id || raw.payload.state.bindingHash !== bindingHash))) {
      throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
    }
    const observations = raw?.payload.state.trials ?? []
    const values = scoreMathReengagement(material, observations)
    return { score: 0, showProductIndex: false, metrics: values,
      qualityFlags: { noObservation: values.firstValid === 0, limited: values.reengageRate === null } }
  },
  metricDefinitionVersion: mathLearningVersion,
  metricDefinitions: Object.fromEntries(measures.map(([key, label, unit, description]) =>
    [key, metric(key, label, taxonomy, unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary',
      { description, availableProfiles: [...profiles] })])),
  qualityDefinitionVersion: mathLearningVersion,
  qualityDefinitions: {
    noObservation: { key: 'noObservation', label: '没有有效观察', description: '首次正式题没有留下有效作答。' },
    limited: { key: 'limited', label: '记录有限', description: '本次没有足够机会计算比例。' },
  },
  profileDefinitionVersion: mathLearningVersion,
  profiles: {
    standard: { profile: 'standard', estimatedMinutes: [8, 14], configPatch: {}, reportCaveats: [limitation] },
    research: { profile: 'research', estimatedMinutes: [8, 14], configPatch: {}, reportCaveats: [limitation] },
  },
  referenceEligibleMetricKeys: [],
  reportDefinitionVersion: mathLearningVersion,
  reportDefinition: { title: name, headlineMetric: 'errorOpportunities', showProductIndex: false,
    primaryMetrics: primary, secondaryMetrics: measures.map(([key]) => key).filter(key => !primary.includes(key)), disclaimer: limitation },
}

export const mathReengageSeeds: CognitiveSeed[] = mathLearningBand.options.flatMap(band => formSchema.options.map(form => {
  const config: MathLearningConfig = { band, form, materialDigest: mathLearningMaterialSha256,
    report: { reportVersion: mathLearningVersion, referenceMode: 'none' } }
  return { testType, ...versions, status: 'DRAFT', config, configVersion: mathLearningConfigVersion(config),
    name: [name, band, form + ' 卷'].join(' · ') }
}))

export const mathReengageGovernance: CognitiveGovernanceV1 = {
  schemaVersion: 1, testType, ...versions, declaredMaturity: 'PILOT',
  protocolApplicability: '学校场景按年段和课程先备冻结原创材料。', claimScope: null, evidence: [], knownLimitations: [limitation],
}

export const mathReengageCatalog: CognitiveLibraryCatalogEntry = {
  testType, taxonomy: { label: name, primary: taxonomy, secondary: [], aliases: [],
    rationale: summary, metrics: ['errorOpportunities', 'reengaged'], reviewedVersions: { '1.0.0/1.0.0': null } },
  educationalPurpose: summary, plainAbilityHint: summary, interactionFamily: 'button_choice', rtSensitivity: 'low',
  fineMotorSensitivity: 'low', adminScientificNotes: limitation, knownLimitations: [limitation],
  sourceNotes: ['数学学习支持场景工具包 v1.0.0'], rightsProvenance: '项目自编的固定材料。',
}

export const mathReengagePresentation: CognitiveParticipantPresentationV1 = {
  schemaVersion: 1, testType, ...versions, presentationVersion: mathLearningVersion, title: name,
  metrics: Object.fromEntries(measures.map(([key, label, unit, explanation]) => [key, { label, explanation, valueUnit: unit }])),
  hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: limitation, suppressTips: true, practicalTips: [],
  protocols: Object.fromEntries(profiles.map(profile => [profile, { tier: 'PILOT', profileLabel: '试测版',
    showProductIndex: false, participantConclusion: summary, reportCaveats: [limitation] }])),
}
