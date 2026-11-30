import { z } from 'zod'
import type { RegistryEntry } from '../../cognitive/cognitive.types'
import type { CognitiveGovernanceV1 } from '../../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../../cognitive/participant-presentation.types'
import type { CognitiveSeed } from '../../cognitive/task-seed.types'
import { metric } from '../../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../private-bank'
import {
  specialtyConfig, specialtyConfigSchema, specialtyConfigVersion, specialtyIdentities, specialtyReportVersion, specialtyVersion,
  type SpecialtyConfig, type SpecialtyTask,
} from './identity'
import { boundSpecialtyBank } from './materials'
import { dynamicTranscript, prepareWorkReview, scienceTranscript, scoreDynamicTranscript, scoreScienceTranscript,
  workTranscript } from './transcripts'

const version = specialtyVersion
const versions = { engineVersion: version, scoringVersion: version }
const profiles = ['standard', 'research'] as const
const transcriptSchema = z.discriminatedUnion('kind', [dynamicTranscript, scienceTranscript, workTranscript])
type Transcript = z.infer<typeof transcriptSchema>
type Unit = 'count' | 'ratio' | 'score'
type Measure = { key: string; label: string; unit: Unit; help: string }
const measure = (key: string, label: string, unit: Unit, help: string): Measure => ({ key, label, unit, help })
const count = (key: string, label: string) => measure(key, label, 'count', label)
const gain = (key: string, label: string) => measure(key, label, 'score', '两阶段满足分母并成功配对时以百分点呈现。')
const fields = ['Planned', 'Presented', 'Valid', 'Correct', 'Accuracy'] as const
const properties = ['planned', 'presented', 'valid', 'correct', 'accuracy'] as const
const labels = ['计划数', '已呈现数', '有效数', '正确数', '正确率']
const group = (prefix: string, title: string) => fields.map((suffix, i) =>
  measure(prefix + suffix, title + labels[i], i === 4 ? 'ratio' : 'count', i === 4 ? '按实际有效题数计算，达到本阶段门槛才展示。' : title + labels[i]))
const dynamicStages = { PRE: '初始推断', NEAR: '教学后应用', FAR: '双步应用', DELAY: '延迟回访' }

const dynamicMetrics = [
  ...Object.entries(dynamicStages).flatMap(([stage, label]) => group(stage.toLowerCase(), label)),
  gain('nearMinusPrePP', '教学后应用与初始推断的差'), gain('delayMinusNearPP', '延迟回访与教学后应用的差'),
  count('guidedFirstCorrect', '引导中首次无提示正确数'), count('guidedFirstN', '首次无提示有效数'),
  measure('guidedFirstCorrectRate', '首次无提示正确率', 'ratio', '分母仅计首次无提示作答。'),
  count('guidedFinalCorrect', '引导最终正确数'), count('guidedFinalN', '引导最终有效数'),
  measure('guidedFinalCorrectRate', '引导最终正确率', 'ratio', '可使用提示，分母为有最终作答的引导题。'),
  count('hintN', '提示统计记录数'),
  measure('hintMean', '每题最大提示等级均值', 'score', '至少 3/4 道引导题有记录时显示。'),
  count('hintMax', '最高提示等级'),
]
const workMetrics = [count('submittedN', '提交作品数'), count('presentedN', '已呈现题数'), count('plannedN', '计划题数')]
export const specialtyNotes: Record<SpecialtyTask, { summary: string; boundary: string; primary: string[]; measures: Measure[]; minutes: [number, number] }> = {
  G04: {
    summary: '分别观察初始推断、教学后应用、双步应用和延迟回访。',
    boundary: '各阶段题目不同，差值仅描述本次表现。没有合格回访时暂不评价保持。双步应用只反映本规则的结构迁移。',
    primary: ['preAccuracy', 'nearAccuracy', 'farAccuracy', 'delayAccuracy'], measures: dynamicMetrics, minutes: [8, 25],
  },
  G05: {
    summary: '记录学生在数学结构、反例、一般化和证明活动中提交的作品。',
    boundary: '作品须经独立双评。有分歧时按点评裁决，得分等待复核。结合每题观察阅读，不据此判断数学天赋。',
    primary: ['submittedN'], measures: workMetrics, minutes: [18, 40],
  },
  G06: {
    summary: '分别观察选择控制变量实验方案与根据所给均值判断证据的表现。',
    boundary: '本次均值差只描述所给数据。两域分开阅读，结果不作为完整研究能力或科学资优的依据。',
    primary: ['designAccuracy', 'evidenceAccuracy'], measures: [...group('design', '控制变量'), ...group('evidence', '证据结论')], minutes: [24, 40],
  },
  G07: {
    summary: '记录创意生成、修订和约束设计的开放作品。',
    boundary: '各项作品须经独立双评，有分歧时由第三人裁决。表达长度不算分，结果不作为创造力等级。',
    primary: ['submittedN'], measures: workMetrics, minutes: [24, 36],
  },
}
const specialtyProcedure: Record<SpecialtyTask, string> = {
  G04: '首访分六题初始推断、统一讲解、四题引导、六题单步和六题双步应用。回访使用同域未曝光的六题，核对 20–36 小时窗。',
  G05: '主试确认理解后施测冻结的六道开放作品题，逐题按四个二元判点双评，按点裁决。',
  G06: '按冻结年段及卷型实施，两类题交替呈现。标准每域十二题，研究每域十八题，分域核算有效观察。',
  G07: '作品分创意生成、修订和约束设计。双评独立编码，按题型及维度核对足量已评作品。',
}
type Facts = Record<string, number | null>
const groupFacts = (prefix: string, row: Record<typeof properties[number], number | null>) =>
  fields.map((suffix, i) => [prefix + suffix, row.planned ? row[properties[i]] : null] as const)
const fail = (): never => { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }

function describeEvidence(transcript: Transcript) {
  if (transcript.kind === 'STUDENT_DEVELOPMENT_DYNAMIC_V1')
    return transcript.state.guided.length > 0 || Object.values(transcript.state.records).some(rows => rows.length > 0)
  return transcript.state.records.length > 0
}

function facts(task: SpecialtyTask, config: SpecialtyConfig, transcript: Transcript, seed: string): Facts {
  const bank = boundSpecialtyBank()
  if (task === 'G04' && config.task === 'G04' && transcript.kind === 'STUDENT_DEVELOPMENT_DYNAMIC_V1') {
    const { stages, ...other } = scoreDynamicTranscript(bank, config, seed, transcript)
    const initial = config.visit === 'INITIAL'
    return { ...Object.fromEntries(Object.entries(stages).flatMap(([key, values]) => groupFacts(key.toLowerCase(), values))),
      ...Object.fromEntries(Object.entries(other).map(([key, value]) => [key, initial || key === 'delayMinusNearPP' ? value : null])) }
  }
  if (task === 'G06' && config.task === 'G06' && transcript.kind === 'STUDENT_DEVELOPMENT_SCIENCE_V1') {
    const { design, evidence } = scoreScienceTranscript(bank, config, seed, transcript)
    return Object.fromEntries([...groupFacts('design', design), ...groupFacts('evidence', evidence)])
  }
  if ((config.task === 'G05' || config.task === 'G07') && task === config.task
    && transcript.kind === 'STUDENT_DEVELOPMENT_WORK_V1' && transcript.task === task) {
    const result = prepareWorkReview(bank, config, seed, transcript)
    return { submittedN: result.artifacts.length, presentedN: result.presented, plannedN: result.planned }
  }
  return fail()
}

function expectedKind(config: SpecialtyConfig) {
  if (config.task === 'G04') return 'STUDENT_DEVELOPMENT_DYNAMIC_V1'
  if (config.task === 'G06') return 'STUDENT_DEVELOPMENT_SCIENCE_V1'
  return 'STUDENT_DEVELOPMENT_WORK_V1'
}
function qualityLimited(config: SpecialtyConfig, metrics: Facts) {
  if (config.task === 'G04') return config.visit === 'DELAY' ? metrics.delayAccuracy == null
    : ['preAccuracy', 'nearAccuracy', 'farAccuracy'].some(key => metrics[key] == null)
  if (config.task === 'G06') return metrics.designAccuracy == null || metrics.evidenceAccuracy == null
  return (metrics.submittedN ?? 0) < (metrics.plannedN ?? Infinity)
}

export function buildSpecialtyExecution(task: SpecialtyTask): RegistryEntry<SpecialtyConfig, Transcript> {
  const { testType, name, primary: construct } = specialtyIdentities[task]
  const { measures, primary, boundary, minutes } = specialtyNotes[task]
  const open = task === 'G05' || task === 'G07'
  const eligibleProfiles = [...profiles]
  return { testType, name, ...versions, category: testType, configSchema: specialtyConfigSchema, trialSchema: transcriptSchema,
    randomizationAlgorithmVersion: 'student-specialty-v1',
    executionSemantics: {
      protocol: { schemaVersion: 1, key: [testType, version, version].join('/'), version, clock: 'performance',
        randomizationAlgorithmVersion: 'student-specialty-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
      metricCategories: Object.fromEntries(measures.map(row => [row.key, testType])),
      qualityEffects: { noObservation: 'invalid', limited: 'limited', pendingReview: 'limited' }, legacyStatus: 'DRAFT',
    },
    recommendedForCreate: false, finalSubmission: { maxTrials: () => 1 },
    score({ config, trials, randomSeed }) {
      if (config.task !== task || trials.length > 1 || (trials[0] && trials[0].trialIndex !== 0)) return fail()
      const transcript = trials[0]?.payload
      if (transcript && (transcript.kind !== expectedKind(config) || transcript.state.phase !== 'finished'
        || (transcript.kind === 'STUDENT_DEVELOPMENT_WORK_V1' && transcript.task !== task))) return fail()
      const observed = transcript && describeEvidence(transcript)
      if (observed && !randomSeed) return fail()
      const metrics = observed ? facts(task, config, transcript, randomSeed!) : Object.fromEntries(measures.map(row => [row.key, null]))
      return { score: 0, showProductIndex: false, metrics, qualityFlags: {
        noObservation: !observed, limited: transcript?.state.endReason !== 'COMPLETED' || qualityLimited(config, metrics),
        pendingReview: open && (metrics.submittedN ?? 0) > 0,
      } }
    },
    metricDefinitionVersion: version,
    metricDefinitions: Object.fromEntries(measures.map(row => [row.key, metric(
      row.key, row.label, construct, row.unit, 'descriptive', primary.includes(row.key) ? 'primary' : 'secondary',
      { description: row.help, availableProfiles: eligibleProfiles },
    )])),
    qualityDefinitionVersion: version,
    qualityDefinitions: {
      noObservation: { key: 'noObservation', label: '缺少观察', description: '未形成可报告的正式记录。' },
      limited: { key: 'limited', label: '部分结果可用', description: '正式观察未完整或有效分母不足。' },
      pendingReview: { key: 'pendingReview', label: '待人工复核', description: '作品已提交。两份独立评分及必要裁决完成后才可报告。' },
    },
    profileDefinitionVersion: version,
    profiles: Object.fromEntries(eligibleProfiles.map(profile => [profile, {
      profile, estimatedMinutes: minutes, configPatch: {}, reportCaveats: [boundary],
    }])),
    referenceEligibleMetricKeys: [], reportDefinitionVersion: specialtyReportVersion,
    reportDefinition: { title: name, headlineMetric: primary[0], primaryMetrics: primary, showProductIndex: false,
      secondaryMetrics: measures.filter(row => !primary.includes(row.key)).map(row => row.key), disclaimer: boundary },
  }
}

export function buildSpecialtySeeds(task: SpecialtyTask): CognitiveSeed[] {
  const { testType, name } = specialtyIdentities[task]
  return (['G46', 'G79', 'G1012'] as const).flatMap(band => (['A', 'B'] as const).flatMap(form => {
    const base = { band, form }
    const configs: SpecialtyConfig[] = task === 'G04' ? (['S', 'N'] as const).flatMap(domain => (['INITIAL', 'DELAY'] as const)
      .map(visit => specialtyConfig({ ...base, task, domain, visit })))
      : profiles.map(mode => specialtyConfig({ ...base, task, mode }))
    return configs.map(config => ({ testType, ...versions, status: 'DRAFT' as const,
      name: [name, band, form + ' 卷', config.task === 'G04' ? config.domain + ' ' + config.visit : config.mode].join(' · '),
      configVersion: specialtyConfigVersion(config), config }))
  }))
}

export function buildSpecialtyGovernance(task: SpecialtyTask): CognitiveGovernanceV1 {
  return { schemaVersion: 1, testType: specialtyIdentities[task].testType, ...versions, declaredMaturity: 'PILOT',
    protocolApplicability: '冻结年段和卷型，学校精确分配和适用同意。', claimScope: null, evidence: [],
    knownLimitations: [specialtyNotes[task].boundary] }
}

export function buildSpecialtyPresentation(task: SpecialtyTask): CognitiveParticipantPresentationV1 {
  const { testType, name } = specialtyIdentities[task]
  const { primary, measures, summary, boundary } = specialtyNotes[task]
  return { schemaVersion: 1, testType, ...versions, presentationVersion: specialtyReportVersion, title: name,
    metrics: Object.fromEntries(measures.map(row => [row.key, { label: row.label, explanation: row.help,
      ...(row.unit === 'score' ? {} : { valueUnit: row.unit }) }])),
    hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: boundary, suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profiles.map(profile => [profile, { tier: 'PILOT', profileLabel: '试测版',
      showProductIndex: false, participantConclusion: summary, reportCaveats: [boundary] }])),
    reportReading: {
      version: specialtyReportVersion, title: name, introduction: summary, summary: { template: summary, metricKeys: [] },
      studentMetricKeys: [...primary, ...measures.filter(row => !primary.includes(row.key)).map(row => row.key)],
      processMetricKeys: [], withholdFlags: ['noObservation'], metricGates: {}, nextStep: boundary,
      popular: { conceptTitle: name, concept: summary, takeaway: boundary, exampleTitle: '活动怎么做', example: summary, scene: 'rules',
        frames: [{ title: '先练习', text: '通过独立例子了解怎样作答。' },
          { title: '完成活动', text: summary }, { title: '阅读记录', text: '结合有效题数或已复核作品阅读本次结果。' }], boundary,
        metricHelp: Object.fromEntries(measures.map(row => [row.key, { label: row.label, explanation: row.help }])) },
      professional: { construct: summary, procedure: specialtyProcedure[task],
        interpretation: boundary, confounders: [boundary], configFields: [{ key: 'band', label: '年段' }, { key: 'form', label: '卷型' }],
        metricNotes: Object.fromEntries(measures.map(row => [row.key, { definition: row.help, readingHint: boundary }])) },
    },
  }
}
