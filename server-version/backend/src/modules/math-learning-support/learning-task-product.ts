import type { z } from 'zod'
import type { RegistryEntry } from '../cognitive/cognitive.types'
import type { CognitiveLibraryCatalogEntry } from '../cognitive/library/catalog-contract'
import type { CognitiveGovernanceV1 } from '../cognitive/onboarding/governance'
import type { CognitiveParticipantPresentationV1 } from '../cognitive/participant-presentation.types'
import type { CognitiveSeed } from '../cognitive/task-seed.types'
import { metric } from '../cognitive/task-primitives'
import { formSchema } from './catalog'
import {
  mathLearningBand, mathLearningConfigSchema, mathLearningConfigVersion, mathLearningMaterialSha256, mathLearningVersion, defaultMathSupportAdministrationTimeZone,
  type MathLearningConfig, type MathLearningType,
} from './learning-identity'

export type MathLearningMetricSpec = readonly [key: string, label: string, unit: 'count' | 'ratio' | 'score', explanation: string]
const version = { engineVersion: mathLearningVersion, scoringVersion: mathLearningVersion }
const profiles = ['standard', 'research'] as const

export function buildMathLearningTaskProduct<Trial>(input: {
  testType: MathLearningType
  name: string
  summary: string
  taxonomy: string
  limitations: string[]
  minutes: [number, number]
  measures: readonly MathLearningMetricSpec[]
  primary: string[]
  qualityDefinitions: RegistryEntry<MathLearningConfig, Trial>['qualityDefinitions']
  trialSchema: z.ZodType<Trial>
  score: RegistryEntry<MathLearningConfig, Trial>['score']
}) {
  const { testType, name, summary, taxonomy, limitations, minutes, measures, primary } = input
  const execution: RegistryEntry<MathLearningConfig, Trial> = {
    testType, name, category: testType, ...version, configSchema: mathLearningConfigSchema, trialSchema: input.trialSchema,
    randomizationAlgorithmVersion: 'fixed-math-support-v1', recommendedForCreate: false,
    executionSemantics: {
      protocol: { schemaVersion: 1, key: [testType, mathLearningVersion, mathLearningVersion].join('/'), version: mathLearningVersion,
        clock: 'performance', randomizationAlgorithmVersion: 'fixed-math-support-v1', trialEnvelopeVersion: 1,
        phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
      metricCategories: Object.fromEntries(measures.map(([key]) => [key, testType])),
      qualityEffects: Object.fromEntries(Object.keys(input.qualityDefinitions).map(key =>
        [key, key === 'noObservation' ? 'invalid' : 'limited'])), legacyStatus: 'DRAFT',
    },
    finalSubmission: { maxTrials: () => 1 },
    score: input.score,
    metricDefinitionVersion: mathLearningVersion,
    metricDefinitions: Object.fromEntries(measures.map(([key, label, unit, description]) =>
      [key, metric(key, label, taxonomy, unit, 'descriptive', primary.includes(key) ? 'primary' : 'secondary',
        { description, availableProfiles: [...profiles] })])),
    qualityDefinitionVersion: mathLearningVersion,
    qualityDefinitions: input.qualityDefinitions,
    profileDefinitionVersion: mathLearningVersion,
    profiles: {
      standard: { profile: 'standard', estimatedMinutes: minutes, configPatch: {}, reportCaveats: limitations },
      research: { profile: 'research', estimatedMinutes: minutes, configPatch: {}, reportCaveats: limitations },
    },
    referenceEligibleMetricKeys: [],
    reportDefinitionVersion: mathLearningVersion,
    reportDefinition: { title: name, headlineMetric: primary[0], showProductIndex: false,
      primaryMetrics: primary, secondaryMetrics: measures.map(([key]) => key).filter(key => !primary.includes(key)),
      disclaimer: limitations.join(' ') },
  }
  const seeds: CognitiveSeed[] = mathLearningBand.options.flatMap(band => formSchema.options.map(form => {
    const config: MathLearningConfig = { band, form, materialDigest: mathLearningMaterialSha256,
      ...(testType === 'ml_math_restudy' ? { administrationTimeZone: defaultMathSupportAdministrationTimeZone } : {}),
      report: { reportVersion: mathLearningVersion, referenceMode: 'none' } }
    return { testType, ...version, status: 'DRAFT', config, configVersion: mathLearningConfigVersion(config),
      name: [name, band, form + ' 卷'].join(' · ') }
  }))
  const governance: CognitiveGovernanceV1 = {
    schemaVersion: 1, testType, ...version, declaredMaturity: 'PILOT',
    protocolApplicability: '学校场景按年段和课程先备冻结原创材料。', claimScope: null, evidence: [], knownLimitations: limitations,
  }
  const catalog: CognitiveLibraryCatalogEntry = {
    testType, taxonomy: { label: name, primary: taxonomy, secondary: [], aliases: [],
      rationale: summary, metrics: primary, reviewedVersions: { '1.0.0/1.0.0': null } },
    educationalPurpose: summary, plainAbilityHint: summary, interactionFamily: 'button_choice', rtSensitivity: 'low',
    fineMotorSensitivity: 'low', adminScientificNotes: limitations.join(' '), knownLimitations: limitations,
    sourceNotes: ['数学学习支持场景工具包 v1.0.0'], rightsProvenance: '项目自编的固定材料。',
  }
  const presentation: CognitiveParticipantPresentationV1 = {
    schemaVersion: 1, testType, ...version, presentationVersion: mathLearningVersion, title: name,
    metrics: Object.fromEntries(measures.map(([key, label, unit, explanation]) => [key, { label, explanation, ...(unit === 'score' ? {} : { valueUnit: unit }) }])),
    hiddenMetrics: [], singleHiddenMetrics: [], disclaimer: limitations.join(' '), suppressTips: true, practicalTips: [],
    protocols: Object.fromEntries(profiles.map(profile => [profile, { tier: 'PILOT', profileLabel: '试测版',
      showProductIndex: false, participantConclusion: summary, reportCaveats: limitations }])),
  }
  return { execution, seeds, governance, catalog, presentation }
}
