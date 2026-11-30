import { z } from 'zod'
import type { CognitiveProfile, RegistryEntry } from '../../cognitive/cognitive.types'
import type { CognitiveLibraryCatalogEntry } from '../../cognitive/library/catalog-contract'
import type { CognitiveGovernanceV1 } from '../../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../../cognitive/participant-presentation.types'
import { metric } from '../../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import {
  controlledMatrixConfigSchema, loadControlledMatrixMaterial,
  matrixControlledIdentities, matrixControlledVersion, type ControlledMatrixConfig, type ControlledMatrixTask,
} from './matrix-material'
import { trainingMatrixDemoConfigSchema, type TrainingMatrixDemoConfig } from './training-matrix-demo'
import { controlledMatrixTranscriptSchema, scoreControlledMatrixTranscript, type ControlledMatrixTranscript } from './matrix-checkpoint'

const version = matrixControlledVersion
const standardProfiles = ['standard', 'research'] as const
const profilesFor = (task: ControlledMatrixTask): readonly CognitiveProfile[] => task === 'R01' ? ['experience', ...standardProfiles] : standardProfiles
const r01ConfigSchema = z.union([controlledMatrixConfigSchema, trainingMatrixDemoConfigSchema])
const demoCaveat = '练习演示仅提供题目反馈。'
const measures = [
  { key: 'correct', label: '答对题数', unit: 'count' },
  { key: 'valid', label: '有效作答题数', unit: 'count' },
  { key: 'presented', label: '已呈现题数', unit: 'count' },
  { key: 'total', label: '题本总题数', unit: 'count' },
  { key: 'accuracy', label: '有效作答正确率', unit: 'ratio' },
  { key: 'skipped', label: '跳过题数', unit: 'count' },
  { key: 'notPresented', label: '未呈现题数', unit: 'count' },
  { key: 'technicalFailure', label: '技术中断题数', unit: 'count' },
  { key: 'withdrawn', label: '退出时已呈现未作答题数', unit: 'count' },
  { key: 'medianRtMs', label: '有效作答用时中位数', unit: 'ms' },
  { key: 'lowerQuartileRtMs', label: '有效作答用时下四分位数', unit: 'ms' },
  { key: 'upperQuartileRtMs', label: '有效作答用时上四分位数', unit: 'ms' },
] as const
const primary = ['correct', 'valid', 'total']
const secondary = measures.map(measure => measure.key).filter(key => !primary.includes(key))
const measureLabels = Object.fromEntries(measures.map(({ key, label, unit }) => [key, {
  label, explanation: label, valueUnit: unit,
}]))
const claim = '观察发现图形规律并整合图形关系的过程。'
const boundary = '图形推理只代表本次任务表现，不能据此判断全面智力。'
const caveat = '题目设计难度尚待真实施测验证，报告仅提供本次任务的描述性指标。'
const construct = '08.01'

export function buildControlledMatrixExecution(task: ControlledMatrixTask): RegistryEntry<ControlledMatrixConfig | TrainingMatrixDemoConfig, ControlledMatrixTranscript> {
  const { testType, name } = matrixControlledIdentities[task]
  const profiles = profilesFor(task)
  return {
    testType, name, category: testType, engineVersion: version, scoringVersion: version,
    configSchema: task === 'R01' ? r01ConfigSchema : controlledMatrixConfigSchema, trialSchema: controlledMatrixTranscriptSchema,
    randomizationAlgorithmVersion: 'frozen-enmr-form-v1',
    executionSemantics: {
      protocol: {
        schemaVersion: 1, key: [testType, version, version].join('/'), version, clock: 'performance',
        randomizationAlgorithmVersion: 'frozen-enmr-form-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'],
      },
      metricCategories: Object.fromEntries(measures.map(({ key }) => [key, testType])),
      qualityEffects: { noObservation: 'invalid', limited: 'limited' }, legacyStatus: 'DRAFT',
    },
    recommendedForCreate: false,
    finalSubmission: { maxTrials: () => 1 },
    score({ config, trials, randomSeed }) {
      if (!randomSeed || trials.length !== 1 || trials[0].trialIndex !== 0) {
        throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
      }
      const formalConfig = controlledMatrixConfigSchema.safeParse(config)
      if (!formalConfig.success) throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
      const material = loadControlledMatrixMaterial(task, formalConfig.data)
      const { participant, research } = scoreControlledMatrixTranscript(material, trials[0].payload)
      return {
        score: 0, showProductIndex: false,
        metrics: Object.fromEntries(measures.map(({ key }) => [key, key === 'correct' && !participant.valid ? null : participant[key]])),
        qualityFlags: { noObservation: !participant.valid, limited: !research.meetsValidResponseThreshold },
      }
    },
    metricDefinitionVersion: version,
    metricDefinitions: Object.fromEntries(measures.map(({ key, label, unit }) => [key,
      metric(key, label, construct, unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary',
        { availableProfiles: [...profiles] })])),
    qualityDefinitionVersion: version,
    qualityDefinitions: {
      noObservation: { key: 'noObservation', label: '有效观察不足', description: '没有可计入的正式观察。' },
      limited: { key: 'limited', label: '描述受限', description: '请查看实际已呈现、有效和计划题数。' },
    },
    profileDefinitionVersion: version,
    profiles: Object.fromEntries(profiles.map(profile => [profile, {
      profile, estimatedMinutes: profile === 'experience' ? [1, 5] : [10, 30], configPatch: {},
      reportCaveats: profile === 'experience' ? [demoCaveat] : [boundary, caveat],
    }])),
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: version,
    reportDefinition: { title: name, headlineMetric: 'correct', showProductIndex: false,
      primaryMetrics: primary, secondaryMetrics: secondary, disclaimer: boundary },
  }
}

export function buildControlledMatrixCatalog(task: ControlledMatrixTask): CognitiveLibraryCatalogEntry {
  const { testType, name, mode } = matrixControlledIdentities[task]
  return {
    testType, taxonomy: { label: name, primary: construct, secondary: [], aliases: [task], rationale: claim,
      metrics: ['correct', 'valid'], reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: claim, plainAbilityHint: claim,
    interactionFamily: mode === 'choice' ? 'button_choice' : 'button_choice',
    rtSensitivity: 'low', fineMotorSensitivity: mode === 'choice' ? 'low' : 'moderate',
    adminScientificNotes: caveat, knownLimitations: [caveat, boundary],
    sourceNotes: ['eduK12 综合智力与非言语推理测评规格 v1.0.0'],
    rightsProvenance: 'eduK12 原创几何候选，审核后以私有档案逐文件绑定。',
  }
}

export function buildControlledMatrixGovernance(task: ControlledMatrixTask): CognitiveGovernanceV1 {
  return {
    schemaVersion: 1, testType: matrixControlledIdentities[task].testType, engineVersion: version, scoringVersion: version,
    declaredMaturity: 'PILOT', protocolApplicability: '使用经审核的固定私有表单及指定施测模式。',
    claimScope: null, evidence: [], knownLimitations: [boundary, caveat],
  }
}

export function buildControlledMatrixPresentation(task: ControlledMatrixTask): CognitiveParticipantPresentationV1 {
  const { testType, name } = matrixControlledIdentities[task]
  return {
    schemaVersion: 1, testType, engineVersion: version, scoringVersion: version, presentationVersion: version,
    title: name, metrics: measureLabels, hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: boundary,
    suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profilesFor(task).map(profile => [profile, {
      tier: 'PILOT', profileLabel: profile === 'experience' ? '练习演示' : '研究试测', showProductIndex: false,
      participantConclusion: profile === 'experience' ? demoCaveat : claim,
      reportCaveats: profile === 'experience' ? [demoCaveat] : [caveat, boundary],
    }])),
    reportReading: {
      version, title: name, introduction: claim, summary: { template: claim, metricKeys: [] },
      studentMetricKeys: [...primary, ...secondary], processMetricKeys: [], withholdFlags: ['noObservation'], metricGates: {},
      nextStep: '结合实际有效题数及施测条件阅读本次结果。',
      popular: {
        conceptTitle: name, concept: claim, takeaway: boundary, exampleTitle: '怎样完成任务', example: claim, scene: 'rules',
        frames: [{ title: '练习', text: '先完成本次的独立练习。' },
          { title: '正式作答', text: '根据图形规律确认作答，可以跳过。' },
          { title: '阅读结果', text: '了解答对数量和有效作答分母。' }],
        boundary, metricHelp: measureLabels,
      },
      professional: {
        construct: claim, procedure: '核对施测模式、设备及固定表单版本，独立完成练习后再按冻结题序施测。',
        interpretation: '有效比例低于 80% 时仅提供本次任务描述。', confounders: [caveat, boundary],
        configFields: [{ key: 'plannedCount', label: '正式题数' }],
        metricNotes: Object.fromEntries(measures.map(({ key, label }) => [key, { definition: label, readingHint: caveat }])),
      },
    },
  }
}
