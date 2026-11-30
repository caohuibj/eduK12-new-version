import type { RegistryEntry, MetricDefinition } from '../../cognitive/cognitive.types'
import type { CognitiveGovernanceV1 } from '../../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../../cognitive/participant-presentation.types'
import type { CognitiveSeed } from '../../cognitive/task-seed.types'
import { metric } from '../../cognitive/task-primitives'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { boundLearningMaterials, boundLearningPlan, learningConfig } from './binding'
import { learningConfigSchema, learningConfigVersion, learningIdentities, learningReportVersion, learningVersion, type LearningConfig } from './identity'
import { LearningProtocolError, type LearningTask } from './materials'
import { scoreChallengeChoice, scoreLearningJudgment, scoreReengagement, scoreRestudyAllocation } from './scoring'
import { learningTranscriptSchema, type LearningTranscript } from './transcript'

const profiles = ['standard', 'research'] as const
type Measure = [key: string, label: string, unit: 'ratio' | 'count' | 'score', description: string]
const calibration: Measure[] = [1, 2, 3].flatMap((level): Measure[] => [
  ['calibrationRate' + level, '校准第 ' + level + ' 档正确率', 'ratio', '实际正确数除以该档有效题数。每档计划 8 题，至少 6 题有效时显示。'],
  ['calibrationN' + level, '校准第 ' + level + ' 档有效题数', 'count', '该档实际有效题数。'],
])
const rates = [
  ['easyExecution', '低档'],
  ['hardExecution', '较难档'],
] as const
export const learningNotes: Record<LearningTask, { summary: string; boundary: string; primary: string[]; measures: Measure[] }> = {
  M01: {
    summary: '任务在本次难度校准后观察不同奖励下的挑战选择。',
    boundary: '选择不分优劣。积分仅供游戏内反馈。算术熟悉度和本次校准影响可用性，结果供教育访谈和研究描述。',
    primary: ['hardChoiceRate', 'validChoices', 'easyExecutionRate', 'hardExecutionRate'],
    measures: [
      ['hardChoiceRate', '较难档选择率', 'ratio', '选较难档的次数除以有效选择数，至少 10/12 次有效才显示。'],
      ['validChoices', '有效选择数', 'count', '独立于正式算式执行情况。共计划 12 次选择。'],
      ['hardChoices', '选择较难档的次数', 'count', '有效选择中选择较难档的次数。'],
      ...[1, 2, 3].flatMap((ratio): Measure[] => [
        ['rewardRate' + ratio, '奖励比 1∶' + ratio + ' 的较难档选择率', 'ratio', '该条件至少 3/4 次选择有效才显示。'],
        ['rewardN' + ratio, '奖励比 1∶' + ratio + ' 的有效选择数', 'count', '该条件实际有效选择数。'],
      ]),
      ...rates.flatMap(([key, label]): Measure[] => [
        [key + 'Rate', label + '执行正确率', 'ratio', '至少 6 道真实执行题有效才显示。'],
        [key + 'N', label + '有效执行题数', 'count', '实际作答且有效的题数。'],
        [key + 'Correct', label + '正确执行题数', 'count', '实际有效作答中的正确题数。'],
      ]),
      ...calibration,
    ],
  },
  M02: {
    summary: '任务观察学生在真实答错后选择重试、看提示、换题或结束的次数。',
    boundary: '结束任务属于有效选择。错误机会不足时留空，本次选择仅用于研究或教育访谈。',
    primary: ['errors', 'validErrorChoices', 'reengageRate'],
    measures: [
      ['errors', '实际初次错误数', 'count', '有合法有效作答但答案不匹配的题数。'],
      ['validErrorChoices', '有效错误后选择数', 'count', '实际错误后已选择重试、提示、换题或结束的次数。'],
      ['reengageRate', '错误后再投入比例', 'ratio', '重试、提示、换题合计除以有效错误后选择。错误与有效选择各至少 4 次才显示。'],
      ['initialRate', '初次作答正确率', 'ratio', '独立于后续尝试的初次正确率。'],
      ['initialN', '初次有效作答数', 'count', '实际有效的初次作答数。'],
      ['retry', '选择重试', 'count', '错误后的重试次数。'],
      ['hint', '选择提示', 'count', '错误后的提示次数。'],
      ['switch', '选择换题', 'count', '错误后的换题次数。'],
      ['end', '选择结束', 'count', '错误后明确选择结束本任务的次数。'],
      ['noChoice', '错误后未选择', 'count', '实际错误后没有形成选择的次数。'],
      ['retrySuccess', '重试正确率', 'ratio', '至少 3 次有效后续尝试才显示。'],
      ['hintSuccess', '提示后正确率', 'ratio', '至少 3 次有效后续尝试才显示。'],
      ['switchSuccess', '换题后正确率', 'ratio', '至少 3 次有效后续尝试才显示。'],
      ...calibration,
    ],
  },
  M03: {
    summary: '任务将对答对可能性的判断与同一项目的实际识别配对。',
    boundary: '结果描述本次概率判断。识别正确率与校准指标分别读，结合学习中断和有效配对数。',
    primary: ['accuracy', 'validN', 'pairs', 'calibrationBiasPP', 'brier'],
    measures: [
      ['accuracy', '识别正确率', 'ratio', '至少 20/24 题有效才显示。'],
      ['validN', '有效识别题数', 'count', '识别阶段实际有效答题数。'],
      ['correctN', '识别正确题数', 'count', '实际有效识别题的正确数。'],
      ['pairs', '有效判断与识别配对数', 'count', '同一项目判断和识别均有效的数量。'],
      ['calibrationBiasPP', '校准偏差（百分点）', 'score', '平均判断概率减实际正确率，按百分点表示，至少 20 对才显示。'],
      ['brier', 'Brier 概率误差', 'score', '配对概率与实际结果的平均平方误差，至少 20 对才显示。'],
      ['auc', '信心辨别 AUC', 'ratio', '至少 20 对且实际正确和错误各不少于 5 对时显示。同级计半。'],
      ...[0, 25, 50, 75, 100].flatMap((level): Measure[] => [
        ['confidenceN' + level, level + '% 概率判断的配对数', 'count', '该概率档的有效配对数。'],
        ['confidenceCorrect' + level, level + '% 概率判断的正确数', 'count', '该概率档中实际答对的题数。'],
        ['confidenceRate' + level, level + '% 概率判断的正确率', 'ratio', '该概率档至少 3 对才显示。'],
      ]),
    ],
  },
  M04: {
    summary: '任务观察同样可查看前测反馈时，自选与系统指定重学的本次前后测变化。',
    boundary: '两轮材料不同，前测反馈本身也可能帮助记忆。结合配对数与反馈条件读本次差值。',
    primary: ['selectedGainPP', 'assignedGainPP', 'selectedPairs', 'assignedPairs', 'gainDifferencePP'],
    measures: [
      ['gainDifferencePP', '自选与指定增益差（百分点）', 'score', '自选增益减指定增益，两种条件达标才显示。'],
      ...(['selected', 'assigned'] as const).flatMap((side): Measure[] => {
        const label = side === 'selected' ? '自选' : '指定'
        return [
          [side + 'Pre', label + '前测正确率', 'ratio', '分母使用同一批至少 10 个前后有效配对。'],
          [side + 'Post', label + '后测正确率', 'ratio', '分母使用同一批至少 10 个前后有效配对。'],
          [side + 'GainPP', label + '增益（百分点）', 'score', '同一批配对中的后测正确率减前测正确率。'],
          [side + 'Pairs', label + '有效配对数', 'count', '计划 12 项中，前后均有有效作答的项数。'],
        ]
      }),
      ['availableWeakCount', '可选择的前测错题数', 'count', '自选条件中实际答错的题数。'],
      ['selectedWeakRate', '已选项目中的前测错题率', 'ratio', '分母为有有效前测的所选项目，至少 5 项才显示。'],
      ['selectedWeakCoverage', '前测错题覆盖率', 'ratio', '已选错题数除以全部可选择错题数，无错题机会时留空。'],
    ],
  },
}

type Facts = Record<string, number | null>
const calibrationFacts = (values: { difficulty: number; valid: number; rate: number | null }[]) =>
  Object.fromEntries(values.flatMap(row => [['calibrationRate' + row.difficulty, row.rate], ['calibrationN' + row.difficulty, row.valid]]))
const groupFacts = (groups: ReturnType<typeof scoreRestudyAllocation>['groups']) =>
  Object.fromEntries(groups.flatMap(row => [
    [row.condition + 'Pre', row.preAccuracy], [row.condition + 'Post', row.postAccuracy],
    [row.condition + 'GainPP', row.gainPP], [row.condition + 'Pairs', row.pairedValid],
  ]))

function hasEvidence(transcript: LearningTranscript) {
  switch (transcript.task) {
    case 'M01': return transcript.state.calibration.length + transcript.state.choices.length > 0
    case 'M02': return transcript.state.calibration.length + transcript.state.attempts.length > 0
    case 'M03': return transcript.state.judgments.length + transcript.state.recognition.length > 0
    case 'M04': return transcript.state.rounds.some(round => round.pre.length + round.post.length > 0)
  }
}

function score(transcript: LearningTranscript, config: LearningConfig, seed: string): Facts {
  const materials = boundLearningMaterials()
  const plan = boundLearningPlan(transcript.task, config, seed, materials)
  if (transcript.state.planHash !== plan.planHash) throw new LearningProtocolError('REFERENCE_MISMATCH')
  if (transcript.task === 'M01' && plan.task === 'M01') {
    const result = scoreChallengeChoice(materials, plan, { calibration: transcript.state.calibration, blocks: transcript.state.choices })
    return { hardChoices: result.hardChoices, validChoices: result.validChoices, hardChoiceRate: result.hardChoiceRate,
      ...calibrationFacts(result.calibration),
      ...Object.fromEntries(result.byReward.flatMap(row => [
        ['rewardN' + row.rewardRatio, row.validChoices], ['rewardRate' + row.rewardRatio, row.hardChoiceRate],
      ])),
      ...Object.fromEntries(rates.flatMap(([key]) => [
        [key + 'Rate', result[key].rate], [key + 'N', result[key].valid], [key + 'Correct', result[key].correct],
      ])) }
  }
  if (transcript.task === 'M02' && plan.task === 'M02') {
    const result = scoreReengagement(materials, plan, { calibration: transcript.state.calibration, blocks: transcript.state.attempts })
    return { ...result.distribution, errors: result.errors, validErrorChoices: result.validErrorChoices,
      reengageRate: result.reengageRate, initialRate: result.initial.rate, initialN: result.initial.valid,
      retrySuccess: result.retrySuccess, hintSuccess: result.hintSuccess, switchSuccess: result.switchSuccess,
      ...calibrationFacts(result.calibration) }
  }
  if (transcript.task === 'M03' && plan.task === 'M03') {
    const result = scoreLearningJudgment(materials, plan, transcript.state)
    return { accuracy: result.recognition.rate, validN: result.recognition.valid, correctN: result.recognition.correct,
      pairs: result.pairs, calibrationBiasPP: result.calibrationBiasPP, brier: result.brier, auc: result.auc,
      ...Object.fromEntries(result.confidenceGroups.flatMap(row => [
        ['confidenceN' + row.level, row.valid], ['confidenceCorrect' + row.level, row.correct], ['confidenceRate' + row.level, row.rate],
      ])) }
  }
  if (transcript.task === 'M04' && plan.task === 'M04') {
    const result = scoreRestudyAllocation(materials, plan, transcript.state.rounds)
    const selected = result.groups.find(group => group.condition === 'selected')!
    return { gainDifferencePP: result.gainDifferencePP, ...groupFacts(result.groups), availableWeakCount: selected.availableWeakCount,
      selectedWeakRate: selected.selectedWeakRate, selectedWeakCoverage: selected.selectedWeakCoverage }
  }
  throw new LearningProtocolError('PROTOCOL_DEVIATION')
}

const versions = { engineVersion: learningVersion, scoringVersion: learningVersion }
export function buildLearningExecution(task: LearningTask): RegistryEntry<LearningConfig, LearningTranscript> {
  const { testType, name, construct } = learningIdentities[task]
  const { primary, measures, boundary } = learningNotes[task]
  const metricDefinitions: Record<string, MetricDefinition> = Object.fromEntries(measures.map(([key, label, unit, description]) => [
    key, metric(key, label, construct, unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary',
      { description, availableProfiles: [...profiles] }),
  ]))
  return {
    testType, name, category: testType, ...versions, configSchema: learningConfigSchema, trialSchema: learningTranscriptSchema,
    randomizationAlgorithmVersion: 'student-learning-v1',
    executionSemantics: {
      protocol: { schemaVersion: 1, key: [testType, learningVersion, learningVersion].join('/'), version: learningVersion,
        clock: 'performance', randomizationAlgorithmVersion: 'student-learning-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
      metricCategories: Object.fromEntries(measures.map(([key]) => [key, testType])),
      qualityEffects: { noObservation: 'invalid', limited: 'limited' }, legacyStatus: 'DRAFT',
    },
    recommendedForCreate: false,
    finalSubmission: { maxTrials: () => 1 },
    score({ config, trials, randomSeed }) {
      if (trials.length > 1 || (trials.length > 0 && (trials[0].trialIndex !== 0 || trials[0].payload.task !== task)))
        throw new LearningProtocolError('PROTOCOL_DEVIATION')
      if (canonicalHash(config) !== canonicalHash(learningConfig(task, config.band, config.form)))
        throw new LearningProtocolError('REFERENCE_MISMATCH')
      const transcript = trials[0]?.payload
      const observed = transcript && hasEvidence(transcript)
      if (observed && !randomSeed) throw new LearningProtocolError('PROTOCOL_DEVIATION')
      const metrics = observed ? score(transcript, config, randomSeed!) : Object.fromEntries(measures.map(([key]) => [key, null]))
      return { score: 0, showProductIndex: false, metrics,
        qualityFlags: { noObservation: !observed, limited: transcript?.state.endReason !== 'COMPLETED' || primary.some(key => metrics[key] == null) } }
    },
    metricDefinitionVersion: learningVersion, metricDefinitions,
    qualityDefinitionVersion: learningVersion, qualityDefinitions: {
      noObservation: { key: 'noObservation', label: '观察不足', description: '当前作答未形成可计入的正式记录。' },
      limited: { key: 'limited', label: '部分结果可用', description: '部分指标缺少足够的有效观察，或任务提前结束。' },
    },
    profileDefinitionVersion: learningVersion,
    profiles: Object.fromEntries(profiles.map(profile => [profile, { profile, estimatedMinutes: [10, 20],
      configPatch: {}, reportCaveats: [boundary] }])),
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: learningReportVersion,
    reportDefinition: { title: name, headlineMetric: primary[0], showProductIndex: false, primaryMetrics: primary, disclaimer: boundary,
      secondaryMetrics: measures.map(([key]) => key).filter(key => !primary.includes(key)) },
  }
}

export function buildLearningSeeds(task: LearningTask): CognitiveSeed[] {
  const { testType, name } = learningIdentities[task]
  return (['G46', 'G79', 'G1012'] as const).flatMap(band => (['A', 'B'] as const).map(form => ({
    testType, ...versions, status: 'DRAFT', name: name + ' · ' + band + ' ' + form + ' 卷',
    configVersion: learningConfigVersion(band, form), config: learningConfig(task, band, form),
  })))
}

export function buildLearningGovernance(task: LearningTask): CognitiveGovernanceV1 {
  return { schemaVersion: 1, testType: learningIdentities[task].testType, ...versions, declaredMaturity: 'PILOT',
    protocolApplicability: '指定年段、中文、学校用途、精确分配及适用同意。', claimScope: null, evidence: [],
    knownLimitations: [learningNotes[task].boundary] }
}

export function buildLearningPresentation(task: LearningTask): CognitiveParticipantPresentationV1 {
  const { testType, name } = learningIdentities[task]
  const { primary, measures, summary, boundary } = learningNotes[task]
  const details = measures.map(([key]) => key).filter(key => !primary.includes(key))
  const presentation = {
    schemaVersion: 1 as const, testType, ...versions, presentationVersion: learningReportVersion,
    title: name,
    metrics: Object.fromEntries(measures.map(([key, label, unit, explanation]) => [key, { label, explanation,
      ...(unit === 'score' ? {} : { valueUnit: unit }) }])),
    hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: boundary, suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profiles.map(profile => [profile, { tier: 'PILOT', profileLabel: '试测版',
      showProductIndex: false, participantConclusion: summary, reportCaveats: [boundary] }])),
    reportReading: {
      version: learningReportVersion, title: name, introduction: summary,
      summary: { template: summary, metricKeys: [] },
      studentMetricKeys: primary, processMetricKeys: details, withholdFlags: ['noObservation'], metricGates: {},
      nextStep: boundary,
      popular: {
        conceptTitle: name, concept: summary, takeaway: boundary, exampleTitle: '怎样完成活动',
        example: summary, scene: task === 'M01' || task === 'M02' ? 'rules' : 'sequence',
        frames: [
          { title: '理解规则', text: '先完成说明和独立练习。' },
          { title: '正式作答', text: summary },
          { title: '查看结果', text: '结合有效题数和任务条件阅读本次观察。' },
        ],
        boundary,
        metricHelp: Object.fromEntries(measures.filter(([key]) => primary.includes(key))
          .map(([key, label, , explanation]) => [key, { label, explanation }])),
      },
      professional: { construct: summary, procedure: '按冻结年段与卷型实施，按实际有效机会或配对分母报告。',
        interpretation: boundary, confounders: [boundary], configFields: [{ key: 'band', label: '年段' }, { key: 'form', label: '卷型' }],
        metricNotes: Object.fromEntries(measures.map(([key, , , definition]) => [key, { definition, readingHint: boundary }])) },
    },
  }
  return presentation as CognitiveParticipantPresentationV1
}
