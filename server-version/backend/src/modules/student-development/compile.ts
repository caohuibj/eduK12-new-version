import { learningConfig } from './learning/binding'
import { learningConfigSchema, learningConfigVersion, learningIdentities, learningReportVersion, learningTaskFromIdentity } from './learning/identity'
import { emotionConfigSchema, emotionConfigVersion, emotionReportVersion, isEmotionIdentity } from './emotion/identity'
import { specialtyConfigSchema, specialtyConfigVersion, specialtyReportVersion, specialtyTaskFromIdentity } from './specialty/identity'
import { plannedSpecialtyConfig } from './specialty/slot'
import { frozenReasoningVisits } from './reasoning/schedule'
import { PRIVATE_STUDENT_BANK_SHA256 } from './private-bank'
import { reasoningConfigSchema, reasoningConfigVersion, reasoningReportVersion, reasoningTaskFromIdentity } from './reasoning/identity'
import { createHash } from 'node:crypto'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { buildCompositePublicationPlan, type CompositePublicationSlotV1, type StudentDevelopmentReportIdentity } from '../assessment-runtime/composite-publication-plan'
import { selectStudentDevelopmentPlan, StudentDevelopmentError, studentDevelopmentManifestHash,
  type StudentDevelopmentSelection, type StudentDevelopmentSlot } from './plans'

type ReportIdentity = StudentDevelopmentReportIdentity
type ContentIdentity =
  | { family: 'SCALE'; toolKey: string; contentVersion: string; parameterVersion: string; reportVersion: string; digest: string }
  | { family: 'FORM_SECTION'; toolKey: string; contentVersion: string; reportVersion: string; digest: string }
  | { family: 'SITUATIONAL'; toolKey: string; contentVersion: string; scoringVersion: string; reportVersion: string; digest: string }
  | { family: 'COGNITIVE'; testType: string; configVersion: string; engineVersion: string; scoringVersion: string;
      profile: 'standard' | 'research'; reportVersion: string; digest: string }

type Binding = { logicalTool: string; identity: ContentIdentity }
export type StudentDevelopmentBindingCatalog = {
  report: ReportIdentity | null
  slots: Readonly<Record<string, Binding>>
}
type ExactSource = {
  identity: ContentIdentity
  entry: 'SCHOOL'
  slot: CompositePublicationSlotV1
}
type ExactSourceResolver = {
  // Implemented by adapters for each phase using its approved source, never from a request body.
  resolveSlot(binding: Binding, scope: StudentDevelopmentSelection, form: 'fixed' | 'A' | 'B'): Promise<ExactSource | null>
  resolveReport(identity: ReportIdentity, scope: StudentDevelopmentSelection): Promise<ReportIdentity | null>
}

const digest = /^[a-f0-9]{64}$/
const exactIdentity = (expected: ContentIdentity | ReportIdentity, actual: ContentIdentity | ReportIdentity) =>
  digest.test(expected.digest) && canonicalHash(expected) === canonicalHash(actual)

function slotMatches(identity: ContentIdentity, declaration: StudentDevelopmentSlot, slot: CompositePublicationSlotV1, band: StudentDevelopmentSelection['band'], form: 'fixed' | 'A' | 'B') {
  switch (identity.family) {
    case 'COGNITIVE': {
      if (slot.unitType !== identity.family || slot.testType !== identity.testType
        || slot.sessionSnapshot.testType !== identity.testType
        || slot.sessionSnapshot.engineVersion !== identity.engineVersion
        || slot.sessionSnapshot.scoringVersion !== identity.scoringVersion
        || slot.sessionSnapshot.configVersion !== identity.configVersion
        || slot.profile !== declaration.mode || slot.profile !== identity.profile) return false
      const learningTask = learningTaskFromIdentity(identity.testType, identity.engineVersion, identity.scoringVersion)
      if (learningTask || Object.prototype.hasOwnProperty.call(learningIdentities, declaration.logicalTool)) {
        if (!learningTask || learningTask !== declaration.logicalTool || form === 'fixed') return false
        const config = learningConfigSchema.safeParse(slot.sessionSnapshot.config)
        const expectedHash = canonicalHash(learningConfig(learningTask, band, form))
        const report = slot.frozenReport
        const presentation = report?.participantPresentation
        return config.success && canonicalHash(config.data) === expectedHash
          && slot.sessionSnapshot.configHash === expectedHash && slot.resolvedConfigHash === expectedHash
          && identity.configVersion === learningConfigVersion(band, form) && identity.reportVersion === learningReportVersion
          && report?.reportDefinitionVersion === learningReportVersion && report.profile === identity.profile
          && presentation?.testType === identity.testType && presentation.engineVersion === identity.engineVersion
          && presentation.scoringVersion === identity.scoringVersion
      }
      const emotion = isEmotionIdentity(identity.testType, identity.engineVersion, identity.scoringVersion)
      if (emotion || declaration.logicalTool === 'H01') {
        const config = emotionConfigSchema.safeParse(slot.sessionSnapshot.config)
        return emotion && declaration.logicalTool === 'H01' && config.success && config.data.band === band
          && config.data.form === form && declaration.administration === 'student'
          && identity.reportVersion === emotionReportVersion && identity.configVersion === emotionConfigVersion(config.data)
      }
      const specialty = specialtyTaskFromIdentity(identity.testType, identity.engineVersion, identity.scoringVersion)
      const expectedSpecialty = form !== 'fixed' ? plannedSpecialtyConfig(declaration, band, form) : undefined
      if (specialty || expectedSpecialty) {
        const config = specialtyConfigSchema.safeParse(slot.sessionSnapshot.config)
        return Boolean(config.success && expectedSpecialty && specialty === declaration.logicalTool
          && canonicalHash(config.data) === canonicalHash(expectedSpecialty)
          && identity.reportVersion === specialtyReportVersion && identity.configVersion === specialtyConfigVersion(config.data))
      }
      const reasoningTask = reasoningTaskFromIdentity(identity.testType, identity.engineVersion, identity.scoringVersion)
      const frozenReasoningExpected = ['G01', 'G02', 'G03'].includes(declaration.logicalTool)
      if (!reasoningTask && !frozenReasoningExpected) return true
      const config = reasoningConfigSchema.safeParse(slot.sessionSnapshot.config)
      if (!config.success || reasoningTask !== declaration.logicalTool
        || config.data.band !== band || config.data.form !== form || config.data.materialDigest !== PRIVATE_STUDENT_BANK_SHA256
        || identity.reportVersion !== reasoningReportVersion || identity.configVersion !== reasoningConfigVersion(config.data)) return false
      return declaration.phase === 'screen' ? ['G_A', 'FULL_FIRST'].includes(config.data.phase)
        : declaration.phase === 'deep' && ['G_B', 'FULL_SECOND'].includes(config.data.phase)
    }
    case 'SCALE':
    case 'SITUATIONAL':
      return slot.unitType === identity.family && slot.instrumentKey === identity.toolKey
        && slot.instrumentVersion === identity.contentVersion
        && (identity.family !== 'SITUATIONAL' || slot.compiledRuntime.scorerVersion === identity.scoringVersion)
    case 'FORM_SECTION':
      // Form C is materialized to a section by the existing publication adapter.
      return slot.unitType === identity.family && slot.sectionId === slot.section.id
  }
}

export function seedStudentDevelopmentForm(input: {
  assignmentOpaqueId: string; planKey: string; version: string; counterbalanceSalt: string
}) {
  const parts = [input.assignmentOpaqueId, input.planKey, input.version, input.counterbalanceSalt]
  if (parts.some(part => !part || part.includes('|'))) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const hash = createHash('sha256').update(parts.join('|')).digest('hex')
  return {
    form: parseInt(hash.slice(0, 8), 16) % 2 === 0 ? 'A' as const : 'B' as const,
    methodOrder: parseInt(hash.slice(8, 16), 16) % 2,
  }
}

/** Compile outside START. All content and report versions come from the server's exact binding catalog. */
export async function compileStudentDevelopmentDraft(input: {
  selection: StudentDevelopmentSelection
  compositeId: string
  form: 'A' | 'B'
  catalog: StudentDevelopmentBindingCatalog
  sources: ExactSourceResolver
}) {
  const { plan, slots } = selectStudentDevelopmentPlan(input.selection)
  if (plan.maturity === 'HOLD') return { state: 'HOLD' as const, blockers: plan.blocked! }
  const { report } = input.catalog
  const missing = slots.filter(slot => !input.catalog.slots[slot.slotKey]).map(slot => slot.logicalTool)
  if (!report || missing.length) return {
    state: 'DRAFT_PILOT' as const,
    blockers: ['PILOT_ONLY', ...(!report ? ['UNBOUND_REPORT'] : []), ...missing.map(tool => `UNBOUND_SLOT:${tool}`)],
  }

  const visits = frozenReasoningVisits(plan.planKey, slots)
  const resolvedReport = await input.sources.resolveReport(report, input.selection)
  if (!resolvedReport || !exactIdentity(report, resolvedReport)) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const bindings = []
  const compositeSlots: CompositePublicationSlotV1[] = []
  for (const slot of slots) {
    const binding = input.catalog.slots[slot.slotKey]
    if (binding.logicalTool !== slot.logicalTool || binding.identity.family !== slot.family)
      throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    const form = slot.form === 'fixed' ? 'fixed' : input.form
    const source = await input.sources.resolveSlot(binding, input.selection, form)
    if (!source || source.entry !== plan.defaultEntry || !exactIdentity(binding.identity, source.identity)
      || !digest.test(source.slot.definitionHash) || !slotMatches(binding.identity, slot, source.slot, input.selection.band, form)) {
      throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    }
    compositeSlots.push({ ...source.slot, slotKey: slot.slotKey, position: slot.position,
      required: slot.requiredForReport })
    bindings.push({ slotKey: slot.slotKey, logicalTool: slot.logicalTool, identity: binding.identity,
      phase: slot.phase, maxSec: slot.maxSec, form, definitionHash: source.slot.definitionHash })
  }
  const publication = buildCompositePublicationPlan({
    compositeId: input.compositeId, title: plan.title, slots: structuredClone(compositeSlots),
    studentDevelopment: { ...input.selection, declarationHash: studentDevelopmentManifestHash },
    studentDevelopmentReport: structuredClone(report),
    ...(plan.planKey === 'H_A' ? { instruction: '这些问题帮助我们了解在学校学习和生活的体验，不是考试，也不会影响你的成绩或参加活动的机会。你可以不回答、随时停止。如果你希望获得帮助，可以告诉学校负责支持的老师。我们会尽量保护你的信息，但如果有紧急安全需要，工作人员可能按规定联系能够提供帮助的人。' } : {}),
    ...(visits ? { instruction: plan.planKey === 'G_A'
      ? '安排两次作答。第一次完成背景、图形矩阵和条件推理后，保存退出。第二次完成空间旋转、兴趣和机会问项。每次安排在 30 分钟内。'
      : '安排三次作答，每次完成一项推理测验。完成一项后保存退出，由学校安排下一次。' } : {}),
  })
  const unsigned = {
    schemaVersion: 1,
    selection: input.selection,
    declarationHash: studentDevelopmentManifestHash,
    purpose: plan.purpose,
    report,
    bindings,
    ...(visits ? { visits } : {}),
    publicationHash: publication.publicationHash,
    slotSetHash: publication.slotSetHash,
  }
  return {
    state: 'DRAFT_PILOT' as const,
    blockers: ['PILOT_ONLY'],
    snapshot: retainImmutableCanonicalValue({ ...structuredClone(unsigned), snapshotHash: canonicalHash(unsigned) }),
    publication,
  }
}
