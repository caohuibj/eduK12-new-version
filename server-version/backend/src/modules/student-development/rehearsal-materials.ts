import { randomUUID } from 'node:crypto'
import { canonicalHash } from '../assessment-runtime/canonical'
import { compileCognitiveRuntime } from '../assessment-runtime/compiler'
import type { CompositePublicationSlotV1 } from '../assessment-runtime/composite-publication-plan'
import { compositeFormSectionDefinitionHash, mapCompositeSection } from '../assessment-runtime/form-section-definition'
import { getCognitiveRegistryEntry } from '../cognitive/cognitive.registry'
import { freezeAssignmentProfile, hashResolvedConfig, readFrozenReport } from '../cognitive/profile-freeze'
import { getCognitiveV2TaskDefinition } from '../cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../cognitive/v2/session-snapshot'
import { compileStudentDevelopmentDraft } from './compile'
import { emotionConfig, emotionConfigVersion, emotionReportVersion, emotionTestType, emotionVersion } from './emotion/identity'
import { studentDevelopmentFormDraft } from './form-materials'
import { learningConfig } from './learning/binding'
import { learningConfigVersion, learningIdentities, learningReportVersion, learningVersion } from './learning/identity'
import { selectStudentDevelopmentPlan, StudentDevelopmentError, type StudentDevelopmentSelection, type StudentDevelopmentSlot } from './plans'
import { reasoningConfig } from './reasoning/binding'
import { reasoningConfigVersion, reasoningIdentities, reasoningReportVersion, reasoningVersion } from './reasoning/identity'
import { developmentReportIdentity } from './reports/report-content'
import { studentDevelopmentScaleDraft } from './scale-materials'
import { specialtyConfigVersion, specialtyIdentities, specialtyReportVersion, specialtyVersion } from './specialty/identity'
import { plannedSpecialtyConfig } from './specialty/slot'

type Band = StudentDevelopmentSelection['band']
type Form = 'A' | 'B'

export function rehearsalCognitiveSource(row: StudentDevelopmentSlot, band: Band, form: Form) {
  const tool = row.logicalTool
  if (tool === 'H01') {
    const config = emotionConfig(band, form)
    return { testType: emotionTestType, config, configVersion: emotionConfigVersion(config), version: emotionVersion, reportVersion: emotionReportVersion }
  }
  const specialty = plannedSpecialtyConfig(row, band, form)
  if (specialty) return { ...specialtyIdentities[specialty.task], config: specialty, configVersion: specialtyConfigVersion(specialty),
    version: specialtyVersion, reportVersion: specialtyReportVersion }
  if (Object.prototype.hasOwnProperty.call(reasoningIdentities, tool)) {
    const config = reasoningConfig(band, form, row.phase === 'screen' ? 'G_A' : 'G_B')
    return { ...reasoningIdentities[tool as keyof typeof reasoningIdentities], config, configVersion: reasoningConfigVersion(config),
      version: reasoningVersion, reportVersion: reasoningReportVersion }
  }
  if (Object.prototype.hasOwnProperty.call(learningIdentities, tool)) {
    const task = tool as keyof typeof learningIdentities
    return { ...learningIdentities[task], config: learningConfig(task, band, form), configVersion: learningConfigVersion(band, form),
      version: learningVersion, reportVersion: learningReportVersion }
  }
  throw new StudentDevelopmentError('REFERENCE_MISMATCH')
}

function materialize(scope: StudentDevelopmentSelection, form: Form, row: ReturnType<typeof selectStudentDevelopmentPlan>['slots'][number]) {
  const id = randomUUID()
  const base = { slotKey: row.slotKey, required: row.requiredForReport, position: row.position }
  if (row.family === 'FORM_SECTION') {
    const draft = studentDevelopmentFormDraft(row.logicalTool, scope)
    const page = draft.definition.pages[0]
    const section = mapCompositeSection({ id, title: page.title, position: row.position,
      items: page.questions.map((question, position) => ({ id: randomUUID(), formType: question.type,
        formLabel: question.prompt, formDefinition: question, formOptions: null, position, required: question.required })) })
    const slot: CompositePublicationSlotV1 = { ...base, unitType: 'FORM_SECTION', section, sectionId: id,
      title: section.title, contextSection: false, definitionHash: compositeFormSectionDefinitionHash(section) }
    return { identity: draft.identity, slot }
  }
  if (row.family === 'SCALE') {
    const draft = studentDevelopmentScaleDraft(row.logicalTool, scope)
    const slot: CompositePublicationSlotV1 = { ...base, unitType: 'SCALE', itemId: id, title: draft.title, name: draft.title,
      scaleId: id, instrumentVersion: draft.identity.contentVersion, instrumentKey: row.logicalTool, instrumentClass: 'STANDARD',
      definitionHash: draft.runtime.sourceDefinitionHash, definition: draft.content, compiledRuntime: draft.runtime, referenceSets: [] }
    return { identity: draft.identity, slot }
  }
  if (row.family !== 'COGNITIVE') throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const { testType, config, version, configVersion, reportVersion } = rehearsalCognitiveSource(row, scope.band, form)
  const definition = getCognitiveV2TaskDefinition(testType, version, version)
  const entry = getCognitiveRegistryEntry(testType, version, version)
  if (!definition || !entry) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const runtime = compileCognitiveRuntime({ definition, instrumentVersion: version })
  const snapshot = createSessionConfigSnapshot({ definition, config, configVersion, runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime: runtime } })
  const frozen = freezeAssignmentProfile({ entry, profile: row.mode, baseConfig: config })
  const digest = canonicalHash(snapshot)
  const identity = { family: 'COGNITIVE' as const, testType, configVersion, engineVersion: version, scoringVersion: version,
    reportVersion, profile: row.mode, digest }
  const slot: CompositePublicationSlotV1 = { ...base, unitType: 'COGNITIVE', itemId: id, testType, title: definition.name,
    sessionSnapshot: snapshot, profile: row.mode, resolvedConfigHash: hashResolvedConfig(config), compiledRuntime: runtime, definitionHash: digest,
    frozenReport: readFrozenReport(frozen.resolvedReportSnapshotEncrypted) }
  return { identity, slot }
}

/** Only the server's exact local releases can supply material. No client-supplied slots or answer keys. */
export async function compileRehearsalPublication(selection: StudentDevelopmentSelection, compositeId: string, form: Form) {
  const { plan, slots } = selectStudentDevelopmentPlan(selection)
  if (plan.maturity === 'HOLD') throw new StudentDevelopmentError('PILOT_ONLY')
  const sources = new Map(slots.map(slot => [slot.logicalTool, materialize(selection, form, slot)]))
  const bindings = Object.fromEntries(slots.map(slot => [slot.slotKey, { logicalTool: slot.logicalTool, identity: sources.get(slot.logicalTool)!.identity }]))
  const compiled = await compileStudentDevelopmentDraft({ selection, compositeId, form, catalog: { slots: bindings, report: developmentReportIdentity },
    sources: { resolveSlot: async binding => ({ entry: 'SCHOOL', ...sources.get(binding.logicalTool)! }), resolveReport: async () => developmentReportIdentity } })
  if (!compiled.publication) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  return compiled.publication
}
