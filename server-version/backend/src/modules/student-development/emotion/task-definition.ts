import type { RegistryEntry } from '../../cognitive/cognitive.types'
import type { CognitiveGovernanceV1 } from '../../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../../cognitive/participant-presentation.types'
import type { CognitiveSeed } from '../../cognitive/task-seed.types'
import { metric } from '../../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../private-bank'
import { emotionConfig, emotionConfigSchema, emotionConfigVersion, emotionReportVersion, emotionTestType, emotionVersion,
  type EmotionConfig } from './identity'
import { boundEmotionBank, emotionDomains } from './materials'
import { emotionTranscript, scoreEmotionTranscript, type EmotionTranscript } from './scoring'

const testType = emotionTestType
const name = '校园情绪理解与情境证据'
const versions = { engineVersion: emotionVersion, scoringVersion: emotionVersion }
const construct = '13.03'
const boundary = '结果描述对本次文字情境证据的理解，仅用于社会情绪教育，不能据此评价情商、共情或临床风险。可练习先询问、区分事件与理解，以及允许复杂情绪。'
const summary = '根据校园短情境的明确线索，判断情绪原因、共存、变化、观点或信息不足。'
const profiles = ['standard', 'research'] as const
const groups = { total: '本次', cause: '原因', mixed: '共存', uncertainty: '信息不足', perspective: '观点', change: '变化' }
const columns = [{ key: 'planned', label: '计划题数', unit: 'count' }, { key: 'presented', label: '已呈现题数', unit: 'count' },
  { key: 'valid', label: '有效数', unit: 'count' }, { key: 'correct', label: '正确数', unit: 'count' },
  { key: 'accuracy', label: '正确率', unit: 'ratio' }] as const
const measureKey = (column: typeof columns[number]['key'], group: string) => group + column[0].toUpperCase() + column.slice(1)
const measurements = Object.entries(groups).flatMap(([group, name]) => columns.map(column => ({ ...column,
  id: measureKey(column.key, group), label: name + column.label,
  description: column.key === 'accuracy' ? (group === 'total' ? '至少 10/12 题有效才报告。' : '至少 3 道本维题有效才报告。') : name + column.label,
})))
const primary = ['totalCorrect', 'totalValid', 'totalAccuracy']
const secondary = measurements.map(row => row.id).filter(key => !primary.includes(key))
const failure = (): never => { throw new StudentDevelopmentProtocolError('PROTOCOL_DEVIATION') }

export function buildEmotionExecution(): RegistryEntry<EmotionConfig, EmotionTranscript> {
  return { testType, name, ...versions, category: testType, configSchema: emotionConfigSchema, trialSchema: emotionTranscript,
    randomizationAlgorithmVersion: 'student-emotion-v1', recommendedForCreate: false, finalSubmission: { maxTrials: () => 1 },
    executionSemantics: {
      protocol: { schemaVersion: 1, key: [testType, emotionVersion, emotionVersion].join('/'), version: emotionVersion,
        clock: 'performance', randomizationAlgorithmVersion: 'student-emotion-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
      metricCategories: Object.fromEntries(measurements.map(row => [row.id, testType])),
      qualityEffects: { noObservation: 'invalid', limited: 'limited' }, legacyStatus: 'DRAFT',
    },
    score({ config, trials, randomSeed }) {
      const record = trials[0]?.payload
      if (trials.length > 1 || (record && (trials[0].trialIndex !== 0 || record.state.phase !== 'finished'))) return failure()
      const observed = Boolean(record?.state.records.length)
      const blank = Object.fromEntries(measurements.map(row => [row.id, null]))
      if (!record || !observed) return { score: 0, showProductIndex: false, metrics: blank,
        qualityFlags: { noObservation: true, limited: true } }
      if (!randomSeed) return failure()
      const result = scoreEmotionTranscript(boundEmotionBank(), config, randomSeed, record)
      const scopes: Record<string, typeof result.total> = { total: result.total, ...result.domains }
      const metrics = Object.fromEntries(['total', ...emotionDomains].flatMap(group => columns.map(column =>
        [measureKey(column.key, group), scopes[group][column.key]])))
      return { score: 0, showProductIndex: false, metrics,
        qualityFlags: { noObservation: false, limited: result.total.accuracy === null || record.state.endReason !== 'COMPLETED' } }
    },
    metricDefinitionVersion: emotionVersion,
    metricDefinitions: Object.fromEntries(measurements.map(row => [row.id, metric(row.id, row.label, construct, row.unit, 'descriptive',
      primary.includes(row.id) ? 'primary' : 'secondary', { description: row.description, availableProfiles: [...profiles] })])),
    qualityDefinitionVersion: emotionVersion, qualityDefinitions: {
      noObservation: { key: 'noObservation', label: '缺少正式观察', description: '练习、未呈现与未作答单列。' },
      limited: { key: 'limited', label: '观察有限', description: '按有效题数和本次作答条件阅读。' },
    },
    profileDefinitionVersion: emotionVersion,
    profiles: Object.fromEntries(profiles.map(profile => [profile, { profile, estimatedMinutes: [8, 12], configPatch: {}, reportCaveats: [boundary] }])),
    referenceEligibleMetricKeys: [], reportDefinitionVersion: emotionReportVersion,
    reportDefinition: { title: name, headlineMetric: 'totalAccuracy', showProductIndex: false,
      primaryMetrics: primary, secondaryMetrics: secondary, disclaimer: boundary },
  }
}
export function buildEmotionSeeds(): CognitiveSeed[] {
  return (['G46', 'G79', 'G1012'] as const).flatMap(band => (['A', 'B'] as const).map(form => {
    const config = emotionConfig(band, form)
    return { testType, ...versions, status: 'DRAFT' as const, name: name + ' · ' + band + ' ' + form + ' 卷',
      configVersion: emotionConfigVersion(config), config }
  }))
}
export function buildEmotionGovernance(): CognitiveGovernanceV1 {
  return { schemaVersion: 1, testType, ...versions, declaredMaturity: 'PILOT',
    protocolApplicability: '学校社会情绪教育，指定年段与冻结文字题本。',
    claimScope: null, evidence: [], knownLimitations: [boundary, '各年段同用文字材料，需分别完成适龄性验证。'] }
}
export const emotionLibraryDescription = { name, construct, summary, boundary, primary }
export function buildEmotionPresentation(): CognitiveParticipantPresentationV1 {
  return { schemaVersion: 1, testType, ...versions, presentationVersion: emotionReportVersion,
    title: name, metrics: Object.fromEntries(measurements.map(row => [row.id, {
      label: row.label, explanation: row.description, valueUnit: row.unit,
    }])), hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: boundary, suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profiles.map(profile => [profile, { tier: 'PILOT', profileLabel: '教育试测',
      showProductIndex: false, participantConclusion: summary, reportCaveats: [boundary] }])),
    reportReading: {
      version: emotionReportVersion, title: name, introduction: summary, summary: { template: summary, metricKeys: [] },
      studentMetricKeys: [...primary, ...secondary], processMetricKeys: [], withholdFlags: ['noObservation'], metricGates: {},
      nextStep: boundary,
      popular: { conceptTitle: name, concept: summary, takeaway: boundary, exampleTitle: '怎么判断', example: summary,
        scene: 'rules', frames: [{ title: '阅读', text: '先读题中的情境。' },
          { title: '核对证据', text: '根据明确文字证据选择，遇到信息不足可跳过。' },
          { title: '理解本次表现', text: '报告根据完成的有效题数描述本次观察。' }], boundary,
        metricHelp: Object.fromEntries(measurements.map(row => [row.id, { label: row.label, explanation: row.description }])) },
      professional: { construct: summary, procedure: '覆盖状态原因、观点和变化等五域。独立练习两题均理解后实施十二道正式题，按域及整体分别核算观察。',
        interpretation: '观察次数或情境信息不足时请保留原分母。各年段分别解释。',
        confounders: ['阅读理解、熟悉程度及情境表达可能影响本次选择。'], configFields: [
          { key: 'band', label: '年段' }, { key: 'form', label: '卷型' }, { key: 'administration', label: '施测方式' },
        ],
        metricNotes: Object.fromEntries(measurements.map(row => [row.id, { definition: row.description, readingHint: boundary }])) },
    },
  }
}
