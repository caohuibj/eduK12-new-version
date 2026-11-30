import { z } from 'zod'
import type { RegistryEntry } from '../cognitive/cognitive.types'
import type { CognitiveGovernanceV1 } from '../cognitive/onboarding/governance'
import type { CognitiveSeed } from '../cognitive/task-seed.types'
import type { CognitiveParticipantPresentationV1 } from '../cognitive/participant-presentation.types'
import type { CognitiveLibraryCatalogEntry } from '../cognitive/library/catalog-contract'
import { metric } from '../cognitive/task-primitives'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { bandSchema, formSchema, getMathSupportTool } from './catalog'
import { mathCoreConfigSchema, mathCoreConfigVersion, mathCoreMaterialSha256, mathCoreTaskId, mathCoreTranscriptKind, mathCoreVersion,
  type MathCoreConfig, type MathCoreTestType } from './core-identity'
import { bindMathCoreTask, loadMathCoreBank } from './core-materials'
import { scoreMathCore } from './core-scoring'
import { coreFacetCorrectKey, coreFacetPositions, coreFacetValidKey } from './core-facets'
import { mathCoreStateSchema } from './core-steps'

const tasks = {
  ml_number_relations: { name: '数学数量与关系', taxonomy: '11.05', summary: '观察对数量、运算和关系的理解。' },
  ml_representation_model: { name: '数学表征与建模', taxonomy: '11.06', summary: '观察如何用图、表、符号或语言表示关系。' },
  ml_reasoning_evidence: { name: '数学推理与证据', taxonomy: '11.05', summary: '观察如何判断依据及结论是否成立。' },
} as const
const versions = { engineVersion: mathCoreVersion, scoringVersion: mathCoreVersion }
const profileNames = ['standard', 'research'] as const
const limitation = '仅描述本次已确认先备的材料表现。A/B 卷没有等值证据。不同卷和材料层的结果不得用来排名。'
const metrics = [
  ['correct', '答对题数', 'count', '答对且有效的正式题数。'],
  ['valid', '有效题数', 'count', '有效正式作答的题数。'],
  ['planned', '计划题数', 'count', '冻结题本的计划正式题数。'],
  ['presented', '已呈现题数', 'count', '实际呈现并记录的正式题数。'],
  ['accuracy', '本次正确率', 'ratio', '有效题达到六道时显示答对数除以有效数。'],
  ['notTaught', '未学题数', 'count', '未确认学习条件而未施测的题数。'],
  ['medianCorrectMs', '正确作答时长中位数', 'ms', '仅用于描述有效的正确作答。'],
] as const
const facetMetrics = coreFacetPositions.flatMap(index => [
  [coreFacetValidKey(index), '知识维度有效题数', 'count', '当前材料知识维度的有效作答数。'],
  [coreFacetCorrectKey(index), '知识维度答对题数', 'count', '当前材料知识维度的有效正确答案数。'],
] as const)
const primary = ['correct', 'valid', 'planned', 'accuracy']
const secondary = metrics.map(row => row[0]).filter(key => !primary.includes(key))
const schema = z.object({
  kind: z.literal(mathCoreTranscriptKind), taskId: z.string().min(1),
  state: mathCoreStateSchema.extend({ phase: z.literal('finished'), endReason: mathCoreStateSchema.shape.endReason.unwrap() }),
}).strict()

export function buildMathCoreExecution(testType: MathCoreTestType): RegistryEntry<MathCoreConfig, z.infer<typeof schema>> {
  const { name, taxonomy } = tasks[testType]
  return {
    testType, name, category: testType, ...versions, configSchema: mathCoreConfigSchema, trialSchema: schema,
    randomizationAlgorithmVersion: 'fixed-math-support-v1', recommendedForCreate: false,
    executionSemantics: {
      protocol: { schemaVersion: 1, key: [testType, mathCoreVersion, mathCoreVersion].join('/'), version: mathCoreVersion,
        clock: 'performance', randomizationAlgorithmVersion: 'fixed-math-support-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
      metricCategories: Object.fromEntries([...metrics, ...facetMetrics].map(([key]) => [key, testType])),
      qualityEffects: { noObservation: 'invalid', limited: 'limited' }, legacyStatus: 'DRAFT',
    },
    finalSubmission: { maxTrials: () => 1 },
    score({ config, trials }) {
      const transcript = trials[0]?.payload
      const id = mathCoreTaskId(testType, config)
      if (trials.length > 1 || (trials[0] && (trials[0].trialIndex !== 0 || transcript?.taskId !== id)))
        throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
      const state = transcript?.state
      const scored = state?.trials.length ? (() => {
        const bank = loadMathCoreBank()
        const binding = bindMathCoreTask(id, config.band, config.form, bank)
        if (state.bindingHash !== binding.bindingHash || state.trials.some((trial, index) => trial.itemId !== binding.items[index]))
          throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH')
        return scoreMathCore(bank.get(id)!, state.trials)
      })() : null
      return { score: 0, showProductIndex: false,
        metrics: {
          ...Object.fromEntries(metrics.map(([key]) => [key, scored ? scored[key]
            : key === 'planned' ? getMathSupportTool(id).itemCount! : key === 'accuracy' || key === 'medianCorrectMs' ? null : 0])),
          ...Object.fromEntries(scored?.facets.flatMap(({ valid, correct }, index) => [
            [coreFacetValidKey(index), valid], [coreFacetCorrectKey(index), correct],
          ]) ?? []),
        },
        qualityFlags: { noObservation: !state || !state.trials.length, limited: scored?.quality !== 'complete' },
      }
    },
    metricDefinitionVersion: mathCoreVersion,
    metricDefinitions: Object.fromEntries([...metrics, ...facetMetrics].map(([key, label, unit, description]) =>
      [key, metric(key, label, taxonomy, unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary', {
        description, availableProfiles: [...profileNames],
      })])),
    qualityDefinitionVersion: mathCoreVersion,
    qualityDefinitions: {
      noObservation: { key: 'noObservation', label: '没有正式作答', description: '这次没有留下可计算的正式题记录。' },
      limited: { key: 'limited', label: '记录有限', description: '请结合计划、已呈现和有效作答数阅读。' },
    },
    profileDefinitionVersion: mathCoreVersion,
    profiles: {
      standard: { profile: 'standard', estimatedMinutes: [8, 14], configPatch: {}, reportCaveats: [limitation] },
      research: { profile: 'research', estimatedMinutes: [8, 14], configPatch: {}, reportCaveats: [limitation] },
    },
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: mathCoreVersion,
    reportDefinition: { title: name, headlineMetric: 'accuracy', showProductIndex: false,
      primaryMetrics: primary, secondaryMetrics: secondary, disclaimer: limitation },
  }
}

export function buildMathCoreSeeds(testType: MathCoreTestType): CognitiveSeed[] {
  const { name } = tasks[testType]
  return bandSchema.options.flatMap(band => formSchema.options.map(form => {
    const config: MathCoreConfig = {
      band, form, materialDigest: mathCoreMaterialSha256, neutralReadAloud: band === 'K' || band === 'P1',
      report: { reportVersion: mathCoreVersion, referenceMode: 'none' },
    }
    return { testType, ...versions, status: 'DRAFT', name: [name, band, form + ' 卷'].join(' · '),
      configVersion: mathCoreConfigVersion(config), config }
  }))
}

export function buildMathCoreGovernance(testType: MathCoreTestType): CognitiveGovernanceV1 {
  return { schemaVersion: 1, testType, ...versions, declaredMaturity: 'PILOT',
    protocolApplicability: '使用经确认的课程先备、材料层和卷型，仅开放获准的学校试测。',
    claimScope: null, evidence: [], knownLimitations: [limitation] }
}

export function buildMathCoreCatalog(testType: MathCoreTestType): CognitiveLibraryCatalogEntry {
  const { name, summary, taxonomy } = tasks[testType]
  return { testType, taxonomy: { label: name, primary: taxonomy, secondary: [], aliases: [],
    rationale: summary, metrics: ['accuracy', 'valid'], reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: summary, plainAbilityHint: summary, interactionFamily: 'button_choice',
    rtSensitivity: 'low', fineMotorSensitivity: 'low', adminScientificNotes: limitation, knownLimitations: [limitation],
    sourceNotes: ['数学学习支持场景工具包 v1.0.0'], rightsProvenance: '项目自编的固定材料。' }
}

export function buildMathCorePresentation(testType: MathCoreTestType): CognitiveParticipantPresentationV1 {
  const { name, summary } = tasks[testType]
  const explanatory = metrics.map(([key, label, unit, explanation]) => [key, { label, explanation, valueUnit: unit }] as const)
  return { schemaVersion: 1, testType, ...versions, presentationVersion: mathCoreVersion, title: name,
    metrics: Object.fromEntries(explanatory), hiddenMetrics: [], singleHiddenMetrics: [],
    disclaimer: limitation, suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profileNames.map(profile => [profile, { tier: 'PILOT', profileLabel: '试测版',
      showProductIndex: false, participantConclusion: summary, reportCaveats: [limitation] }])),
  }
}
