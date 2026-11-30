import type { RegistryEntry } from '../../cognitive/cognitive.types'
import type { CognitiveLibraryCatalogEntry } from '../../cognitive/library/catalog-contract'
import type { CognitiveGovernanceV1 } from '../../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../../cognitive/participant-presentation.types'
import { metric } from '../../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import { controlledReasoningTranscriptSchema, scoreControlledReasoningTranscript, type ControlledReasoningTranscript } from './checkpoint'
import {
  controlledReasoningConfigSchema, controlledReasoningIdentities, loadControlledReasoningMaterial, reasoningControlledVersion,
  type ControlledReasoningConfig, type ControlledReasoningTask,
} from './material'

const version = reasoningControlledVersion
const profiles = ['standard', 'research'] as const
const measures = [
  { key: 'numerator', label: '作答得分', unit: 'count' },
  { key: 'denominator', label: '可计分满分', unit: 'count' },
  { key: 'validItems', label: '有效作答题数', unit: 'count' },
  { key: 'missingItems', label: '缺失题数', unit: 'count' },
  { key: 'pendingItems', label: '待评分题数', unit: 'count' },
  { key: 'medianMs', label: '有效作答时间中位数', unit: 'ms' },
] as const
const primary = ['numerator', 'denominator', 'validItems']
const secondary = ['missingItems', 'pendingItems', 'medianMs']
const measureLabels = Object.fromEntries(measures.map(({ key, label, unit }) => [key, {
  label, explanation: label, valueUnit: unit,
}]))
const procedures: Record<ControlledReasoningTask, string> = {
  T01: '听到两个事物后，用自己的话概括共同之处。',
  T02: '解释词义，低龄独立施测使用图片命名和用途。',
  T03: '回答生活、一般事实以及工具和文化知识问题。',
  T04: '解释实际情境中的原因、约定和后果。',
  T05: '选择和旋转图块，按照目标图案完成构造。',
  T06: '观察目标图形并选择可以拼出它的一组零件。',
  T08: '根据给定的图形等重关系，选出与目标等重的一组。',
  T09: '每行选择一个对象，使它们具有共同类别、功能或关系。',
  T10: '听完固定的语音问题后口头作答。',
  T11: '根据有限的集合前提，判断结论是否必然成立。',
}
const caveat = '试测指标描述本次任务表现，正式常模需要独立标定。'
const reviewNote = '人工评分任务在复核完成后生成可计分结果。'

export function buildControlledReasoningExecution(task: ControlledReasoningTask): RegistryEntry<ControlledReasoningConfig, ControlledReasoningTranscript> {
  const { testType, name, construct } = controlledReasoningIdentities[task]
  return {
    testType, name, category: testType, engineVersion: version, scoringVersion: version,
    configSchema: controlledReasoningConfigSchema, trialSchema: controlledReasoningTranscriptSchema,
    randomizationAlgorithmVersion: 'frozen-ecab-reasoning-form-v1',
    executionSemantics: {
      protocol: {
        schemaVersion: 1, key: [testType, version, version].join('/'), version, clock: 'performance',
        randomizationAlgorithmVersion: 'frozen-ecab-reasoning-form-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'],
      },
      metricCategories: Object.fromEntries(measures.map(({ key }) => [key, testType])),
      qualityEffects: { missing: 'invalid', pending: 'limited' }, legacyStatus: 'DRAFT',
    },
    recommendedForCreate: false,
    finalSubmission: { maxTrials: () => 1 },
    score({ config, trials, randomSeed }) {
      if (!randomSeed || trials.length !== 1 || trials[0].trialIndex !== 0)
        throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
      const material = loadControlledReasoningMaterial(task, config)
      const { raw, quality } = scoreControlledReasoningTranscript(task, material, trials[0].payload)
      const reportable = quality.status === 'VALID'
      return {
        score: 0, showProductIndex: false,
        metrics: {
          numerator: reportable ? raw.numerator : null, denominator: reportable ? raw.denominator : null,
          validItems: quality.validItems, pendingItems: quality.pendingItems, missingItems: quality.missingItems,
          medianMs: reportable ? raw.medianMs : null,
        },
        qualityFlags: { missing: quality.status === 'MISSING', pending: quality.status === 'PENDING_REVIEW' },
      }
    },
    metricDefinitionVersion: version,
    metricDefinitions: Object.fromEntries(measures.map(({ key, label, unit }) => [key,
      metric(key, label, construct, unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary',
        { availableProfiles: [...profiles] })])),
    qualityDefinitionVersion: version,
    qualityDefinitions: {
      missing: { key: 'missing', label: '无有效作答', description: '当前记录中没有可用于计分的题目。' },
      pending: { key: 'pending', label: '待评分', description: reviewNote },
    },
    profileDefinitionVersion: version,
    profiles: Object.fromEntries(profiles.map(profile => [profile, {
      profile, estimatedMinutes: [10, 30], configPatch: {}, reportCaveats: [caveat, reviewNote],
    }])),
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: version,
    reportDefinition: { title: name, headlineMetric: 'numerator', showProductIndex: false,
      primaryMetrics: primary, secondaryMetrics: secondary, disclaimer: caveat },
  }
}

export function buildControlledReasoningCatalog(task: ControlledReasoningTask): CognitiveLibraryCatalogEntry {
  const { testType, name, construct } = controlledReasoningIdentities[task]
  const procedure = procedures[task]
  return {
    testType, taxonomy: { label: name, primary: construct, secondary: [], aliases: [task], rationale: procedure,
      metrics: ['numerator', 'validItems'], reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: procedure, plainAbilityHint: procedure,
    interactionFamily: ['T01', 'T02', 'T03', 'T04', 'T10'].includes(task) ? 'typed_recall' : 'button_choice',
    rtSensitivity: 'low', fineMotorSensitivity: task === 'T05' ? 'moderate' : 'low',
    adminScientificNotes: caveat, knownLimitations: [caveat, reviewNote],
    sourceNotes: ['eduK12 综合智力与非言语推理测评规格 v1.0.0'],
    rightsProvenance: '项目原创材料，使用前由专家审核并绑定私有题本归档。',
  }
}

export function buildControlledReasoningGovernance(task: ControlledReasoningTask): CognitiveGovernanceV1 {
  return {
    schemaVersion: 1, testType: controlledReasoningIdentities[task].testType, engineVersion: version, scoringVersion: version,
    declaredMaturity: 'PILOT', protocolApplicability: '使用经审核的分龄固定表单及指定施测模式。',
    claimScope: null, evidence: [], knownLimitations: [caveat, reviewNote],
  }
}

export function buildControlledReasoningPresentation(task: ControlledReasoningTask): CognitiveParticipantPresentationV1 {
  const { testType, name } = controlledReasoningIdentities[task]
  const procedure = procedures[task]
  return {
    schemaVersion: 1, testType, engineVersion: version, scoringVersion: version, presentationVersion: version,
    title: name, metrics: measureLabels, hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: caveat,
    suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profiles.map(profile => [profile, {
      tier: 'PILOT', profileLabel: '研究试测', showProductIndex: false, participantConclusion: procedure, reportCaveats: [caveat, reviewNote],
    }])),
    reportReading: {
      version, title: name, introduction: procedure, summary: { template: procedure, metricKeys: [] },
      studentMetricKeys: [...primary, ...secondary], processMetricKeys: [], withholdFlags: ['missing', 'pending'], metricGates: {},
      nextStep: '结合实际有效题数及施测条件阅读本次结果。',
      popular: {
        conceptTitle: name, concept: procedure, takeaway: caveat, exampleTitle: '怎样完成任务', example: procedure, scene: 'rules',
        frames: [{ title: '练习', text: '先完成独立练习。' },
          { title: '正式作答', text: procedure },
          { title: '阅读结果', text: '查看可计分满分、有效数量和待评分状态。' }],
        boundary: caveat, metricHelp: measureLabels,
      },
      professional: {
        construct: procedure, procedure: '使用与年龄、施测模式和设备绑定的固定表单。',
        interpretation: reviewNote, confounders: [caveat],
        configFields: [{ key: 'plannedCount', label: '正式题数' }],
        metricNotes: Object.fromEntries(measures.map(({ key, label }) => [key, { definition: label, readingHint: caveat }])),
      },
    },
  }
}
