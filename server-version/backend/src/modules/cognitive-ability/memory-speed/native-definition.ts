import type { RegistryEntry } from '../../cognitive/cognitive.types'
import type { CognitiveLibraryCatalogEntry } from '../../cognitive/library/catalog-contract'
import type { CognitiveGovernanceV1 } from '../../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../../cognitive/participant-presentation.types'
import { metric } from '../../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../../student-development/private-bank'
import type { MemorySpeedReport } from './index'
import {
  controlledMemorySpeedConfigSchema, controlledMemorySpeedIdentities, loadControlledMemorySpeedMaterial,
  memorySpeedControlledVersion, type ControlledMemorySpeedConfig, type ControlledMemorySpeedTask,
} from './native-material'
import { nativeMemorySpeedTranscriptSchema, scoreNativeMemorySpeedTranscript, type NativeMemorySpeedTranscript } from './native-transcript'

const version = memorySpeedControlledVersion
const profiles = ['standard', 'research'] as const
const caveat = '结果仅描述本次任务表现。使用经审核的年龄、设备和施测方式，报告没有标准分。'
const timingCaveat = '计时或呈现中断的记录按无效处理。'
const procedures: Record<ControlledMemorySpeedTask, string> = {
  'T12-T13': '先按原顺序复述，再在独立的倒背分段按相反顺序复述。两段分别报告。',
  T12: '听完后按原顺序输入数字。', T13: '听完后从最后一个数字开始倒序输入。',
  T14: '听完后按从小到大的顺序输入数字，保留重复数字。', T15: '听完后先排数字，再按字母表顺序排字母。',
  T16: '按提示的长度，回忆最后播放的数字。', T17: '观察连续呈现的图形，随后按原顺序选择。',
  T18: '观察先后出现的位置图，按本区块规则选择对应位置。', T19: '在固定时段内使用图例完成符号与数字配对。',
  T20: '在固定时段内判断每行是否含有给定目标。', T21: '在两个固定时段内分别标记规则和随机图版中的目标。',
  T22: '在主试观察下按顺序快速读出点阵数量。', T23: '在主试观察下按顺序快速命名熟悉的文字或数字。',
  T24: '学习符号与内容的配对，完成即时回忆、延迟回忆和再认。',
}
const descriptiveCount = 'count' as const
const measures = {
  numerator: ['本次正确数', descriptiveCount], denominator: ['有效计分数', descriptiveCount],
  validItems: ['有效作答数', descriptiveCount], plannedItems: ['计划作答数', descriptiveCount],
  pendingItems: ['待复核作答数', descriptiveCount], positionCorrect: ['位置正确数', descriptiveCount],
  totalPositions: ['有效位置数', descriptiveCount], maxSpan: ['最大正确广度', descriptiveCount],
  forwardNumerator: ['数字顺背正确串数', descriptiveCount], forwardDenominator: ['数字顺背有效串数', descriptiveCount],
  forwardPlanned: ['数字顺背计划串数', descriptiveCount], backwardNumerator: ['数字倒背正确串数', descriptiveCount],
  backwardDenominator: ['数字倒背有效串数', descriptiveCount], backwardPlanned: ['数字倒背计划串数', descriptiveCount],
  correctPerMinute: ['每分钟正确数', descriptiveCount], accuracy: ['有效作答正确率', 'ratio'],
  regularHits: ['规则图版命中数', descriptiveCount], regularTargets: ['规则图版目标数', descriptiveCount],
  randomHits: ['随机图版命中数', descriptiveCount], randomTargets: ['随机图版目标数', descriptiveCount],
  firstNamingRate: ['第一图版每秒正确数', descriptiveCount], secondNamingRate: ['第二图版每秒正确数', descriptiveCount],
  delayedCorrect: ['延迟回忆正确数', descriptiveCount], delayedValid: ['延迟回忆有效数', descriptiveCount],
  recognitionCorrect: ['再认正确数', descriptiveCount], recognitionValid: ['再认有效数', descriptiveCount],
} as const
type Measure = keyof typeof measures
const fractionalCounts: ReadonlySet<Measure> = new Set(['correctPerMinute', 'firstNamingRate', 'secondNamingRate'])
const extras: Partial<Record<ControlledMemorySpeedTask, readonly Measure[]>> = {
  'T12-T13': ['forwardNumerator', 'forwardDenominator', 'forwardPlanned', 'backwardNumerator', 'backwardDenominator', 'backwardPlanned'],
  T12: ['positionCorrect', 'totalPositions', 'maxSpan'], T13: ['positionCorrect', 'totalPositions', 'maxSpan'],
  T14: ['positionCorrect', 'totalPositions', 'maxSpan'], T15: ['positionCorrect', 'totalPositions', 'maxSpan'],
  T16: ['positionCorrect', 'totalPositions', 'maxSpan'], T17: ['positionCorrect', 'totalPositions', 'maxSpan'],
  T19: ['correctPerMinute', 'accuracy'], T20: ['correctPerMinute', 'accuracy'],
  T21: ['regularHits', 'regularTargets', 'randomHits', 'randomTargets'],
  T22: ['firstNamingRate', 'secondNamingRate'], T23: ['firstNamingRate', 'secondNamingRate'],
  T24: ['delayedCorrect', 'delayedValid', 'recognitionCorrect', 'recognitionValid'],
}
function reportKeys(task: ControlledMemorySpeedTask) {
  const base: Measure[] = ['validItems', 'plannedItems', 'pendingItems']
  const general = task === 'T12-T13' || task === 'T21' || task === 'T22' || task === 'T23' ? [] : ['numerator', 'denominator'] as const
  return [...general, ...(extras[task] ?? []), ...base]
}

function sequenceMetric(report: MemorySpeedReport) {
  if (report.raw.kind !== 'sequence') throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
  return report.raw
}
function rawNativeMetrics(report: MemorySpeedReport, plannedItems: number): Record<string, number | null> {
  const { raw, quality } = report
  const common = { validItems: quality.statuses.VALID, pendingItems: quality.statuses.PENDING_RATING, plannedItems }
  switch (raw.kind) {
    case 'sequence':
      return { ...common, numerator: raw.completeCorrect, denominator: raw.validTrials || null,
        positionCorrect: raw.positionCorrect, totalPositions: raw.totalPositions || null, maxSpan: raw.maxSpan }
    case 'spatial':
      return { ...common, numerator: raw.completeCorrect, denominator: raw.validTrials || null }
    case 'coding':
    case 'search':
      return { ...common, numerator: raw.answered ? raw.correctCount : null,
        denominator: raw.correctCount === null ? null : raw.answered || null,
        correctPerMinute: raw.correctPerMinute, accuracy: raw.accuracy }
    case 'cancellation': {
      const regular = raw.blocks.find(block => block.layout === 'regular')
      const random = raw.blocks.find(block => block.layout === 'random')
      return { ...common, regularHits: regular?.hits ?? null, regularTargets: regular?.hits == null ? null : regular.targets,
        randomHits: random?.hits ?? null, randomTargets: random?.hits == null ? null : random.targets }
    }
    case 'naming':
      return { ...common, firstNamingRate: raw.blocks[0]?.correctPerSecond ?? null, secondNamingRate: raw.blocks[1]?.correctPerSecond ?? null }
    case 'association':
      return { ...common, validItems: raw.immediate.validTrials, numerator: raw.immediate.correct,
        denominator: raw.immediate.validTrials || null, delayedCorrect: raw.delayed.correct,
        delayedValid: raw.delayed.validTrials || null, recognitionCorrect: raw.recognition.correct,
        recognitionValid: raw.recognition.validTrials || null }
  }
}

export function buildControlledMemorySpeedExecution(task: ControlledMemorySpeedTask): RegistryEntry<ControlledMemorySpeedConfig, NativeMemorySpeedTranscript> {
  const { testType, name, construct } = controlledMemorySpeedIdentities[task]
  const keys = reportKeys(task)
  return {
    testType, name, category: testType, engineVersion: version, scoringVersion: version,
    configSchema: controlledMemorySpeedConfigSchema, trialSchema: nativeMemorySpeedTranscriptSchema,
    randomizationAlgorithmVersion: 'frozen-ecab-memory-speed-form-v1',
    executionSemantics: {
      protocol: {
        schemaVersion: 1, key: [testType, version, version].join('/'), version, clock: 'performance',
        randomizationAlgorithmVersion: 'frozen-ecab-memory-speed-form-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'],
      },
      metricCategories: Object.fromEntries(keys.map(key => [key, testType])),
      qualityEffects: { missing: 'invalid', pending: 'limited', timingInvalid: 'limited' }, legacyStatus: 'DRAFT',
    },
    recommendedForCreate: false,
    finalSubmission: { maxTrials: () => 1 },
    score({ config, trials, randomSeed }) {
      if (!randomSeed || trials.length !== 1 || trials[0].trialIndex !== 0)
        throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION')
      const material = loadControlledMemorySpeedMaterial(task, config)
      const report = scoreNativeMemorySpeedTranscript(task, material, trials[0].payload)
      if ('forward' in report) {
        const forward = sequenceMetric(report.forward)
        const backward = sequenceMetric(report.backward)
        const validItems = forward.validTrials + backward.validTrials
        return { score: 0, showProductIndex: false, metrics: {
          forwardNumerator: forward.completeCorrect, forwardDenominator: forward.validTrials || null,
          forwardPlanned: material.compound!.forward.items.length,
          backwardNumerator: backward.completeCorrect, backwardDenominator: backward.validTrials || null,
          backwardPlanned: material.compound!.backward.items.length,
          validItems, plannedItems: config.plannedCount,
          pendingItems: report.forward.quality.statuses.PENDING_RATING + report.backward.quality.statuses.PENDING_RATING,
        }, qualityFlags: { missing: validItems === 0, pending: false, timingInvalid: false } }
      }
      return { score: 0, showProductIndex: false, metrics: rawNativeMetrics(report, config.plannedCount), qualityFlags: {
        missing: report.quality.statuses.VALID === 0,
        pending: report.quality.statuses.PENDING_RATING > 0,
        timingInvalid: 'timingInvalid' in report.quality.flags && report.quality.flags.timingInvalid === true,
      } }
    },
    metricDefinitionVersion: version,
    metricDefinitions: Object.fromEntries(keys.map((key, index) => [key, metric(key, measures[key][0], construct, measures[key][1],
      'descriptive', index === 0 ? 'primary' : 'secondary', {
        availableProfiles: [...profiles],
        ...(fractionalCounts.has(key) ? { valueType: 'number' as const } : {}),
      })])),
    qualityDefinitionVersion: version,
    qualityDefinitions: {
      missing: { key: 'missing', label: '无有效作答', description: '当前记录中没有可用于计分的题目。' },
      pending: { key: 'pending', label: '待复核', description: '人工记录等待复核。' },
      timingInvalid: { key: 'timingInvalid', label: '计时受限', description: timingCaveat },
    },
    profileDefinitionVersion: version,
    profiles: Object.fromEntries(profiles.map(profile => [profile, {
      profile, estimatedMinutes: task === 'T24' ? [25, 50] : [3, 20], configPatch: {}, reportCaveats: [caveat, timingCaveat],
    }])),
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: version,
    reportDefinition: { title: name, headlineMetric: keys[0], showProductIndex: false,
      primaryMetrics: keys.slice(0, 2), secondaryMetrics: keys.slice(2), disclaimer: caveat },
  }
}

export function buildControlledMemorySpeedCatalog(task: ControlledMemorySpeedTask): CognitiveLibraryCatalogEntry {
  const { testType, name, construct } = controlledMemorySpeedIdentities[task]
  const procedure = procedures[task]
  return {
    testType, taxonomy: { label: name, primary: construct, secondary: [], aliases: [task], rationale: procedure,
      metrics: reportKeys(task).slice(0, 4), reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: procedure, plainAbilityHint: procedure,
    interactionFamily: ['T12-T13', 'T12', 'T13', 'T14', 'T15', 'T16'].includes(task) ? 'keypad_sequence' : 'button_choice',
    rtSensitivity: ['T19', 'T20', 'T21', 'T22', 'T23'].includes(task) ? 'high' : 'low',
    fineMotorSensitivity: ['T18', 'T19', 'T20', 'T21'].includes(task) ? 'moderate' : 'low',
    adminScientificNotes: caveat, knownLimitations: [caveat, timingCaveat],
    sourceNotes: ['eduK12 综合智力与非言语推理测评规格 v1.0.0'],
    rightsProvenance: '原创私有题本和音频，启用前需要文件级许可及签名审核。',
  }
}

export function buildControlledMemorySpeedGovernance(task: ControlledMemorySpeedTask): CognitiveGovernanceV1 {
  return {
    schemaVersion: 1, testType: controlledMemorySpeedIdentities[task].testType, engineVersion: version, scoringVersion: version,
    declaredMaturity: 'PILOT', protocolApplicability: '经审核的固定年龄、设备和施测方式。',
    claimScope: null, evidence: [], knownLimitations: [caveat, timingCaveat],
  }
}

export function buildControlledMemorySpeedPresentation(task: ControlledMemorySpeedTask): CognitiveParticipantPresentationV1 {
  const { testType, name } = controlledMemorySpeedIdentities[task]
  const keys = reportKeys(task)
  const procedure = procedures[task]
  const labels = Object.fromEntries(keys.map(key => [key, { label: measures[key][0], explanation: measures[key][0], valueUnit: measures[key][1] }]))
  return {
    schemaVersion: 1, testType, engineVersion: version, scoringVersion: version, presentationVersion: version,
    title: name, metrics: labels, hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: caveat, suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profiles.map(profile => [profile, {
      tier: 'PILOT', profileLabel: '研究试测', showProductIndex: false, participantConclusion: procedure, reportCaveats: [caveat, timingCaveat],
    }])),
    reportReading: {
      version, title: name, introduction: procedure, summary: { template: procedure, metricKeys: [] },
      studentMetricKeys: keys, processMetricKeys: [], withholdFlags: ['missing', 'pending'], metricGates: {},
      nextStep: '结合有效作答数、缺失情况以及施测条件阅读本次结果。',
      popular: {
        conceptTitle: name, concept: procedure, takeaway: caveat, exampleTitle: '怎样完成任务', example: procedure, scene: 'rules',
        frames: [{ title: '练习', text: '先完成受控练习。' }, { title: '正式作答', text: procedure },
          { title: '阅读结果', text: '查看有效数量和分项结果。' }],
        boundary: caveat, metricHelp: labels,
      },
      professional: {
        construct: procedure, procedure: '施测前核对分龄协议、设备和固定表单，逐阶段记录呈现、回答及中断情况。', interpretation: caveat, confounders: [timingCaveat],
        configFields: [{ key: 'plannedCount', label: '计划正式试次数' }],
        metricNotes: Object.fromEntries(keys.map(key => [key, { definition: measures[key][0], readingHint: caveat }])),
      },
    },
  }
}
