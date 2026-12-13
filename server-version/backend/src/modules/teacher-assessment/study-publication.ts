import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { teacherWavePlan, frozenWavePlan, cohortPlanSchema } from './wave-plan'
import { compileFixedChoiceModule } from './bank.compiler'
import { loadTeacherBank, pinnedTeacherText, type TeacherScenario } from './release.manifest'

const text = z.string().trim().min(1)
const sha = z.string().regex(/^[a-f0-9]{64}$/)
const unique = z.array(text).refine(v => new Set(v).size === v.length, 'Duplicate module')
const version = z.literal('1.0.0')
const exactScale = z.object({
  instrumentKey: text, instrumentVersion: text, scoringVersion: text, sourceSha256: sha,
  CReleaseId: text, PReleaseId: text, RReleaseId: text, publicationCapabilityId: text, organizationGrantId: text,
  commercialNature: text, purpose: text, audience: text, allowedEntry: text,
}).strict()
export const studyCreateSchema = z.object({
  scenario: z.enum(['A','B','C']), mode: z.enum(['DEMO','RESEARCH','DEVELOPMENT']), purpose: z.literal('RESEARCH_AND_DEVELOPMENT'),
  timezone: text.refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false } }, 'Invalid IANA timezone'),
  consentVersion: version, retentionDays: z.number().int().min(1).max(365), selectedModules: unique, optionalScaleBindings: z.array(exactScale),
}).strict()
export const activateStudySchema = z.object({ expectedManifestHash: sha, approvalRecordRef: text, participantContactRef: text }).strict()
// Real participation opens after the native submission and end-to-end research flows are implemented.
export function participantRuntimeBlocker(mode:'DEMO'|'RESEARCH'|'DEVELOPMENT') {
  return mode==='DEMO' ? null : {code:'PARTICIPANT_RUNTIME_PENDING',path:'mode',message:'真人研究须在完整作答、交卷与报告流程验收后开放'}
}
export type TeacherStudyDraft = z.infer<typeof studyCreateSchema>
const presets = z.object({ sourceCommit: z.string().regex(/^[0-9a-f]{40}$/), versions: z.object({ spec: version, content: version, scoring: version, report: version }),
  publicationPresets: z.object({ A: z.object({ requiredModules: unique }), B: z.object({ requiredModules: unique }),
    C: z.object({ bankForms: unique, requiredActivityModules: unique, formsDeliveredPerWave: z.literal(1) }) }) })
const registry = z.object({ defaultEnabled: z.literal(false), records: z.array(z.object({ identity: z.object({ instrumentKey: text, instrumentVersion: text }),
  scoring: z.object({ scoringVersion: text }), sourceSha256: sha })) })
const runtimeDigest = '62391512bad3958df867cb93d6b8a064afa09bd6fc8a432c78226ed062a14788'
const scaleDigest = '4d84d988ab345b001e9f164819cd61ea65d61d5c8a81d43c919eaea73f50589f'
const feedbackDigest = '9a9f057b05d6b069d30f3e314a0883b52639b62c1d7a4383657c2fbf56b20828'

// Produced by the server's project-governance adapter. Caller-supplied grants and runtime hashes are never draft fields.
const authoritySchema = z.object({
  manifestId: z.uuid(), organizationId: text, audiencePolicyHash: sha, wavePlanRef: text,
  cohortPlan: cohortPlanSchema.optional(),
  scaleReceipts: z.array(z.object({ binding: exactScale, bindingId: text, organizationId: text, effectivePolicyHash: sha }).strict()),
}).strict()
export type TeacherPublicationAuthority = z.infer<typeof authoritySchema>
type Issue = { code: string; path: string; message: string }
type RuntimeIdentity = { instrumentKey: string; instrumentVersion: string; definitionHash: string; compiledRuntimeHash: string }

export function compiledTeacherModules(bank:ReturnType<typeof loadTeacherBank>) {
  const modules = [...bank.fixedModules.map(m => ({moduleId:m.moduleId,...compileFixedChoiceModule(m)})),...bank.evidenceModules]
  modules.push(...bank.developmentLessons.map(lesson=>lesson.native))
  if (bank.newTeacherLearning) modules.push(bank.newTeacherLearning)
  if (bank.dynamicModule) modules.push(bank.dynamicModule)
  return modules
}

export function loadPublicationCatalog(root: string, scenario: TeacherScenario) {
  const bank = loadTeacherBank(root,scenario)
  const policy = presets.parse(JSON.parse(pinnedTeacherText(root,'seeds/runtime_contract.json',runtimeDigest)))
  const external = registry.parse(JSON.parse(pinnedTeacherText(root,'seeds/external_scale_registry.json',scaleDigest)))
  pinnedTeacherText(root,'seeds/feedback_contract.json',feedbackDigest)
  const preset = policy.publicationPresets[scenario]
  const required = 'bankForms' in preset ? [...preset.bankForms,...preset.requiredActivityModules] : preset.requiredModules
  const runtimes: Record<string, RuntimeIdentity> = {}
  for (const m of compiledTeacherModules(bank)) {
    runtimes[m.moduleId] = { instrumentKey: m.runtime.instrumentKey, instrumentVersion: m.runtime.instrumentVersion, definitionHash: m.runtime.sourceDefinitionHash,
      compiledRuntimeHash: m.runtime.compiledRuntimeHash }
  }
  return retainImmutableCanonicalValue({ scenario, bankId: bank.bankId, bankHash: bank.bankHash, versions: policy.versions, specVersion:policy.versions.spec, sourceCommit: policy.sourceCommit,
    required, practiceHash:bank.practice.contentHash, wavePlan:teacherWavePlan(scenario,required,bank.longitudinal), bindings: bank.bindings, runtimes, external: external.records, feedbackPolicy: feedbackDigest })
}
export type PublicationCatalog = ReturnType<typeof loadPublicationCatalog>

export function previewStudyPublication(rawDraft: unknown, catalog: PublicationCatalog, rawAuthority: TeacherPublicationAuthority) {
  const draft = studyCreateSchema.parse(rawDraft), authority = authoritySchema.parse(rawAuthority)
  if (draft.scenario !== catalog.scenario) throw new Error('Wrong publication catalog for study')
  const blockingErrors: Issue[] = []
  const issue = (code: string, path: string, message: string) => blockingErrors.push({ code, path, message })
  if (draft.scenario === 'C' && !authority.cohortPlan) issue('COHORT_PLAN_REQUIRED','wavePlanRef','请核验培训队列和时间安排')
  const runtimeIssue=participantRuntimeBlocker(draft.mode)
  if (runtimeIssue) blockingErrors.push(runtimeIssue)
  const selected = new Set(draft.selectedModules)
  for (const id of catalog.required) if (!selected.has(id)) issue('REQUIRED_MODULE_MISSING', 'selectedModules', id)
  for (const id of selected) if (!catalog.bindings.some(b => b.moduleId === id)) issue('UNKNOWN_MODULE', 'selectedModules', id)
  const moduleBindings = catalog.bindings.filter(b => selected.has(b.moduleId)).map(b => {
    const native = catalog.runtimes[b.moduleId]
    if (b.kind === 'PARTICIPANT_RUNTIME' && !native) issue('NATIVE_RUNTIME_UNAVAILABLE','selectedModules',b.moduleId)
    return { moduleId: b.moduleId, kind: b.kind, requiredForCore: draft.scenario !== 'C' && b.kind === 'PARTICIPANT_RUNTIME' && catalog.required.includes(b.moduleId),
      instrumentKey: native?.instrumentKey ?? null, instrumentVersion: native?.instrumentVersion ?? null, itemIds: [...b.itemIds],
      definitionHash: native?.definitionHash ?? null, compiledRuntimeHash: native?.compiledRuntimeHash ?? null }
  })
  const receipts: { bindingId: string; effectivePolicyHash: string }[] = []
  const seen = new Set<string>()
  for (const [index, binding] of draft.optionalScaleBindings.entries()) {
    const path = 'optionalScaleBindings.' + index
    if (seen.has(binding.instrumentKey)) { issue('DUPLICATE_BINDING',path,binding.instrumentKey); continue }
    seen.add(binding.instrumentKey)
    const record = catalog.external.find(r => r.identity.instrumentKey === binding.instrumentKey && r.identity.instrumentVersion === binding.instrumentVersion)
    if (!record || record.scoring.scoringVersion !== binding.scoringVersion || record.sourceSha256 !== binding.sourceSha256) {
      issue('SOURCE_VERSION_MISMATCH',path,binding.instrumentKey); continue
    }
    const matching = authority.scaleReceipts.filter(r => r.organizationId === authority.organizationId && canonicalHash(r.binding) === canonicalHash(binding))
    const [proof] = matching
    if (matching.length !== 1 || receipts.some(r => r.bindingId === proof.bindingId) || binding.purpose !== draft.purpose || binding.allowedEntry !== 'SURVEY') { issue('SCALE_BINDING_UNAVAILABLE',path,binding.instrumentKey); continue }
    receipts.push({ bindingId: proof.bindingId, effectivePolicyHash: proof.effectivePolicyHash })
  }
  receipts.sort((a,b) => a.bindingId < b.bindingId ? -1 : a.bindingId > b.bindingId ? 1 : 0)
  const frozenManifestPreview = retainImmutableCanonicalValue({ manifestId: authority.manifestId, scenario: draft.scenario,
    bankId: catalog.bankId, bankHash: catalog.bankHash, sourceCommit: catalog.sourceCommit, contentVersion: catalog.versions.content,
    teacherScoringVersion: catalog.versions.scoring, reportVersion: catalog.versions.report, moduleBindings, wavePlanRef: frozenWavePlan(authority.wavePlanRef,catalog.wavePlan,authority.cohortPlan,catalog.practiceHash).ref,
    feedbackPolicy: catalog.feedbackPolicy, audiencePolicyHash: canonicalHash({ organizationId: authority.organizationId, policy: authority.audiencePolicyHash, specVersion:catalog.specVersion, purpose: draft.purpose, mode: draft.mode, consentVersion: draft.consentVersion, retentionDays: draft.retentionDays, timezone: draft.timezone, receipts }),
    optionalScaleBindingIds: receipts.map(r => r.bindingId) })
  return { blockingErrors, warnings: [] as Issue[], frozenManifestPreview, manifestHash: canonicalHash(frozenManifestPreview) }
}
