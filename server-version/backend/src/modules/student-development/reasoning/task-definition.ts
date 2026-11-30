import { z } from 'zod'
import type { RegistryEntry } from '../../cognitive/cognitive.types'
import type { CognitiveGovernanceV1 } from '../../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../../cognitive/participant-presentation.types'
import type { CognitiveSeed } from '../../cognitive/task-seed.types'
import { metric } from '../../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { assertReasoningConfig, boundReasoningMaterials, reasoningConfig } from './binding'
import {
  reasoningConfigSchema, reasoningConfigVersion, reasoningIdentities, reasoningPhase, reasoningReportVersion, reasoningVersion,
  type ReasoningConfig,
} from './identity'
import type { ReasoningTask } from './materials'
import { freezeReasoningPlan } from './protocol'
import { scoreReasoning } from './scoring'
import { reasoningStepState } from './steps'

const profiles = ['standard', 'research'] as const
const versions = { engineVersion: reasoningVersion, scoringVersion: reasoningVersion }
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const transcriptSchema = z.object({
  kind: z.literal('STUDENT_DEVELOPMENT_REASONING_V1'),
  task: z.enum(['G01', 'G02', 'G03']),
  caseBinding: digest,
  prior: z.object({ seed: z.string().min(1).max(240), hash: digest }).strict().nullable(),
  state: reasoningStepState.extend({ phase: z.literal('finished'),
    endReason: reasoningStepState.shape.endReason.unwrap() }).strict(),
}).strict()
type Transcript = z.infer<typeof transcriptSchema>

export const reasoningNotes: Record<ReasoningTask, { summary: string; limitation: string; scene: 'sequence' | 'rules' }> = {
  G01: { summary: '观察根据图形矩阵的行列关系补全图案的表现。', limitation: '题目设计复杂度未校准。有限图案可能允许其他规则。',
    scene: 'rules' },
  G02: { summary: '观察同时使用多条约束来判断角色顺序的表现。', limitation: '题目设计复杂度未校准。阅读约束和熟悉排布规则会影响本次表现。',
    scene: 'sequence' },
  G03: { summary: '观察从固定方向辨认立体图形旋转结果的表现。', limitation: '题目设计复杂度未校准。本任务无标准 PSVT/R 常模，天花板仍待验证。',
    scene: 'rules' },
}
const boundary = '仅描述本任务的观察，不据此推断智商、资优资格或推理能力等级。'
const stageLabel = ['本次', '设计复杂度 1', '设计复杂度 2', '设计复杂度 3']
const metricKinds = [
  { key: 'Correct', label: '正确数', unit: 'count', explanation: '有证据且符合计入条件的正确作答数。' },
  { key: 'Valid', label: '有效数', unit: 'count', explanation: '符合计入条件的实际作答数，是正确率分母。' },
  { key: 'Presented', label: '已呈现数', unit: 'count', explanation: '已经实际呈现的正式题数。' },
  { key: 'Planned', label: '计划数', unit: 'count', explanation: '本次冻结题本的正式题数。' },
  { key: 'Accuracy', label: '正确率', unit: 'ratio', explanation: '正确数除以有效题数。有效作答达到该题本的要求时显示。' },
] as const
const measurements = stageLabel.flatMap((section, i) => metricKinds.map(item => ({
  ...item, key: (i === 0 ? 'total' : 'level' + i) + item.key, label: section + item.label,
})))
const primary = ['totalCorrect', 'totalValid', 'totalPresented', 'totalPlanned', 'totalAccuracy']
const secondary = measurements.map(row => row.key).filter(key => !primary.includes(key))
const ceilingText = '本题本不能进一步区分更高表现'

function facts(task: ReasoningTask, config: ReasoningConfig, transcript: Transcript, seed?: string) {
  if (!seed || transcript.task !== task) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const bank = boundReasoningMaterials()
  const scope = { task, band: config.band, form: config.form, seed, caseBinding: transcript.caseBinding }
  const expectedPrior = config.phase === 'G_B' ? 'G_A' : config.phase === 'FULL_SECOND' ? 'FULL_FIRST' : null
  if (Boolean(transcript.prior) !== Boolean(expectedPrior)) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const prior = transcript.prior && expectedPrior
    ? freezeReasoningPlan(bank, { ...scope, seed: transcript.prior.seed }, expectedPrior) : undefined
  if (prior?.planHash !== transcript.prior?.hash) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const plan = freezeReasoningPlan(bank, scope, config.phase, prior)
  if (transcript.state.planHash !== plan.planHash) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  const scored = scoreReasoning(bank, plan, transcript.state.observations)
  const entries = [scored.total, ...scored.byDifficulty].flatMap((row, i) => {
    const prefix = i === 0 ? 'total' : 'level' + i
    return [[prefix + 'Correct', row.correct], [prefix + 'Valid', row.valid], [prefix + 'Presented', row.presented],
      [prefix + 'Planned', row.planned], [prefix + 'Accuracy', row.accuracy]] as const
  })
  return { metrics: Object.fromEntries(entries), ceiling: Boolean(scored.ceilingNote) }
}

export function buildReasoningExecution(task: ReasoningTask): RegistryEntry<ReasoningConfig, Transcript> {
  const { testType, name, construct } = reasoningIdentities[task]
  const disclaimer = reasoningNotes[task].limitation + ' ' + boundary
  return {
    testType, name, category: testType, ...versions, configSchema: reasoningConfigSchema, trialSchema: transcriptSchema,
    randomizationAlgorithmVersion: 'student-reasoning-v1',
    executionSemantics: {
      protocol: { schemaVersion: 1, key: [testType, reasoningVersion, reasoningVersion].join('/'), version: reasoningVersion,
        clock: 'performance', randomizationAlgorithmVersion: 'student-reasoning-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
      metricCategories: Object.fromEntries(measurements.map(({ key }) => [key, testType])),
      qualityEffects: { noObservation: 'invalid', limited: 'limited', ceiling: 'none' }, legacyStatus: 'DRAFT',
    },
    recommendedForCreate: false,
    finalSubmission: { maxTrials: () => 1 },
    score({ config, trials, randomSeed }) {
      assertReasoningConfig(config)
      if (trials.length > 1 || (trials[0] && trials[0].trialIndex !== 0))
        throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
      const transcript = trials[0]?.payload
      if (transcript && transcript.task !== task) throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      const observed = (transcript?.state.observations.length ?? 0) > 0
      const result = transcript && observed ? facts(task, config, transcript, randomSeed) : undefined
      const count = config.phase === 'G_A' || config.phase === 'FULL_FIRST' ? 12 : 24
      const noEvidence = Object.fromEntries(measurements.map(({ key }) => [key,
        !transcript || key.endsWith('Accuracy') ? null : key === 'totalPlanned' ? count : key.endsWith('Planned') ? count / 3 : 0]))
      const metrics: Record<string, number | null> = result?.metrics
        ?? noEvidence
      return { score: 0, showProductIndex: false, metrics, qualityFlags: {
        noObservation: !transcript, limited: transcript?.state.endReason !== 'COMPLETED' || metrics.totalAccuracy == null,
        ceiling: result?.ceiling ?? false,
      } }
    },
    metricDefinitionVersion: reasoningVersion,
    metricDefinitions: Object.fromEntries(measurements.map(row => [row.key,
      metric(row.key, row.label, construct, row.unit, 'descriptive', primary.includes(row.key) ? 'primary' : 'secondary',
        { description: row.explanation, availableProfiles: [...profiles] })])),
    qualityDefinitionVersion: reasoningVersion, qualityDefinitions: {
      noObservation: { key: 'noObservation', label: '观察不足', description: '未记录正式作答过程。' },
      limited: { key: 'limited', label: '部分结果可用', description: '请查看计划、已呈现和有效作答数。' },
      ceiling: { key: 'ceiling', label: ceilingText, description: ceilingText },
    },
    profileDefinitionVersion: reasoningVersion,
    profiles: Object.fromEntries(profiles.map(profile => [profile, { profile, estimatedMinutes: [12, 24],
      configPatch: {}, reportCaveats: [disclaimer] }])),
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: reasoningReportVersion,
    reportDefinition: { title: name, headlineMetric: 'totalAccuracy', showProductIndex: false, primaryMetrics: primary,
      disclaimer, secondaryMetrics: secondary },
  }
}

export function buildReasoningSeeds(task: ReasoningTask): CognitiveSeed[] {
  const { testType, name } = reasoningIdentities[task]
  return (['G46', 'G79', 'G1012'] as const).flatMap(band => (['A', 'B'] as const).flatMap(form =>
    reasoningPhase.options.map(phase => {
      const config = reasoningConfig(band, form, phase)
      return { testType, ...versions, status: 'DRAFT' as const,
        name: [name, band, form + ' 卷', phase.replace('_', '-')].join(' · '),
        configVersion: reasoningConfigVersion(config), config }
    })))
}

export function buildReasoningGovernance(task: ReasoningTask): CognitiveGovernanceV1 {
  return { schemaVersion: 1, testType: reasoningIdentities[task].testType, ...versions, declaredMaturity: 'PILOT',
    protocolApplicability: '指定年段、卷型，中文学校环境，须用于批准的精确分配。',
    claimScope: null, evidence: [], knownLimitations: [reasoningNotes[task].limitation, boundary] }
}

export function buildReasoningPresentation(task: ReasoningTask): CognitiveParticipantPresentationV1 {
  const { testType, name } = reasoningIdentities[task]
  const { summary, limitation, scene } = reasoningNotes[task]
  return {
    schemaVersion: 1, testType, ...versions, presentationVersion: reasoningReportVersion, title: name,
    metrics: Object.fromEntries(measurements.map(row => [row.key,
      { label: row.label, explanation: row.explanation, valueUnit: row.unit }])),
    hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: boundary, suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profiles.map(profile => [profile, { tier: 'PILOT', profileLabel: '试测版',
      showProductIndex: false, participantConclusion: summary, reportCaveats: [limitation, boundary] }])),
    reportReading: {
      version: reasoningReportVersion, title: name, introduction: summary, summary: { template: summary, metricKeys: [] },
      studentMetricKeys: [...primary, ...secondary], processMetricKeys: [], withholdFlags: ['noObservation'], metricGates: {},
      nextStep: '结合有效题数、任务条件和其他教育观察阅读本次结果。',
      popular: { conceptTitle: name, concept: summary, takeaway: boundary, exampleTitle: '怎样完成活动', example: summary, scene,
        frames: [{ title: '练习', text: '先阅读说明并完成独立练习。' }, { title: '选择并确认', text: '逐题确认或跳过。' },
          { title: '阅读结果', text: '查看实际答对的题数以及有效题数。' }], boundary,
        metricHelp: Object.fromEntries(measurements.map(row => [row.key, { label: row.label, explanation: row.explanation }])) },
      professional: { construct: summary, procedure: '按冻结年段、卷型和访次实施。时长用于施测管理，按实际有效题计分。',
        interpretation: 'G-A 各档不少于 3/4，整体不少于 10/12。G-B 各档不少于 6/8，整体不少于 20/24。低于门槛时只读观察数。',
        confounders: [limitation, boundary], configFields: [
          { key: 'band', label: '年段' }, { key: 'form', label: '卷型' }, { key: 'phase', label: '访次' },
        ],
        metricNotes: Object.fromEntries(measurements.map(row => [row.key, { definition: row.explanation, readingHint: limitation }])) },
    },
  }
}
