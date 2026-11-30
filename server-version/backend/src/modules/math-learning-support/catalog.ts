import { z } from 'zod'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import ageBands from './materials/age_bands.json'
import adapters from './materials/adapters.json'
import scenarioProtocols from './materials/scenario_protocols.json'
import toolCatalog from './materials/tool_catalog.json'
import studentForms from './materials/student_forms.json'
import adultForms from './materials/adult_forms.json'
import studentScales from './materials/student_scales.json'
import adultScales from './materials/adult_scales.json'
import reportRules from './materials/report_rules.json'
import supportActions from './materials/support_actions.json'

export const bandSchema = z.enum(['K', 'P1', 'P2', 'P3', 'J', 'H'])
export type MathSupportBand = z.infer<typeof bandSchema>
export const formSchema = z.enum(['A', 'B'])
export const roleSchema = z.enum(['STUDENT', 'PARENT', 'TEACHER_CLASS', 'TEACHER_OBSERVER'])
export type MathSupportRole = z.infer<typeof roleSchema>
export const knowledgeStateSchema = z.enum(['TAUGHT', 'NOT_TAUGHT', 'UNSURE'])

const roleMaterials = z.object({
  contextForm: z.string(),
  tools: z.array(z.string()),
  optional: z.array(z.string()).optional(),
  keepCaregiversSeparate: z.boolean().optional(),
  oncePerClass: z.boolean().optional(),
  oncePerAssignedStudent: z.boolean().optional(),
})
const alternativeSchema = z.object({
  replace: z.array(z.string()).nonempty(),
  with: z.tuple([z.string()]),
  materialBand: bandSchema.optional(),
  when: z.enum([
    'EXPLICIT_FULL_ORIGINAL_SELECTION',
    'PREREQUISITE_NOT_CONFIRMED_AND_LOWER_FIXED_MATERIAL_EXPLICITLY_CHOSEN',
  ]),
  beforeFreezeOnly: z.literal(true),
})
const profiles = z.array(z.object({
  band: bandSchema,
  form: formSchema,
  protocolKey: z.string(),
  version: z.literal('1.0.0'),
  maxSegmentMinutes: z.number().int().positive(),
  studentSegments: z.array(z.array(z.string()).nonempty()).nonempty(),
  contextForm: z.string(),
  endForm: z.string(),
  selfReportItemCount: z.number().int().nonnegative(),
  parent: roleMaterials,
  teacherClass: roleMaterials,
  teacherObserver: roleMaterials,
  optionalStudentTools: z.array(z.string()),
  optionalLearningMaxPerSession: z.literal(1),
  explicitAlternatives: z.array(alternativeSchema),
})).length(12).parse(scenarioProtocols.profiles)

const toolSchema = z.object({
  id: z.string(),
  kind: z.enum(['SCALE', 'FORM_SECTION', 'COGNITIVE', 'COGNITIVE_LEARNING', 'SITUATIONAL']),
  origin: z.enum(['NEW', 'REUSE']),
  band: bandSchema.optional(),
  bands: z.array(bandSchema).optional(),
  form: formSchema.nullish(),
  itemCount: z.number().int().positive().optional(),
  sourceFile: z.string().optional(),
  sourceBlobSha: z.string().regex(/^[a-f0-9]{40}$/).optional(),
  sourceId: z.string().optional(),
  sourceIds: z.array(z.string()).optional(),
  toolKey: z.string().optional(),
  testType: z.string().optional(),
  profile: z.string().optional(),
  engineVersion: z.string().optional(),
  contentVersion: z.string().optional(),
  configVersion: z.string().optional(),
  scoringVersion: z.string().optional(),
  parameterVersion: z.string().nullish(),
  reportVersion: z.string().nullish(),
  respondentPurpose: z.string(),
  status: z.string(),
  scientificMaturity: z.string(),
  productionAdmission: z.string().optional(),
  defaultDependency: z.boolean().optional(),
  assignmentEnabled: z.boolean().optional(),
})
export type MathSupportTool = Readonly<z.infer<typeof toolSchema>>

const formTools = [
  ...studentForms.forms.map(form => ({
    id: form.form_key, band: bandSchema.parse(form.band), version: form.version,
    respondentPurpose: form.band === 'K' ? 'STUDENT_CONTEXT_ASSISTED' : 'STUDENT_CONTEXT',
  })),
  { id: studentForms.k_interview.form_key, band: 'K' as const, version: studentForms.k_interview.version, respondentPurpose: 'STUDENT_CONTEXT_ASSISTED' },
  { id: studentForms.post_session.form_key, version: studentForms.post_session.version, respondentPurpose: 'STUDENT_CONTEXT' },
  ...adultForms.forms.map((form, index) => ({
    id: form.form_id, version: adultForms.version,
    respondentPurpose: ['PARENT_SELF', 'TEACHER_CLASS', 'TEACHER_OBSERVER'][index],
  })),
].map(form => ({
  id: form.id, ...('band' in form && form.band ? { band: form.band } : {}),
  kind: 'FORM_SECTION', origin: 'NEW', sourceId: form.id, contentVersion: form.version,
  respondentPurpose: form.respondentPurpose, status: 'DRAFT', scientificMaturity: 'PILOT',
}))

const tools = z.array(toolSchema).parse([...toolCatalog.tools, ...formTools])
const exposure = z.array(z.object({
  toolId: z.string(), confirmationKey: z.string(), label: z.string().optional(),
  requiredExposure: z.array(z.string()).nonempty(),
})).parse(adapters.exposureMapping)

function uniqueIndex<T extends object>(rows: readonly T[], key: (row: T) => string): ReadonlyMap<string, T> {
  const result = new Map(rows.map(row => [key(row), retainImmutableCanonicalValue(row)]))
  if (result.size !== rows.length) throw new Error('Duplicate math support declaration')
  return result
}

const profilesById = uniqueIndex(profiles, row => row.protocolKey)
const toolsById = uniqueIndex(tools, row => row.id)
const exposureByTool = uniqueIndex(exposure, row => row.toolId)
for (const row of profiles) {
  for (const id of [
    row.contextForm, row.endForm, ...row.studentSegments.flat(), ...row.optionalStudentTools,
    ...[row.parent, row.teacherClass, row.teacherObserver].flatMap(role => [role.contextForm, ...role.tools, ...(role.optional ?? [])]),
    ...row.explicitAlternatives.flatMap(rule => [...rule.replace, ...rule.with]),
  ]) {
    if (!toolsById.has(id)) throw new Error(`Unknown math support tool: ${id}`)
  }
}
for (const row of tools) {
  if ((row.kind === 'COGNITIVE' || row.kind === 'COGNITIVE_LEARNING') && !exposureByTool.has(row.id))
    throw new Error(`Missing prerequisite declaration: ${row.id}`)
}

export const kitVersion = toolCatalog.version
export const reportIdentity = retainImmutableCanonicalValue(toolCatalog.derivedReportIdentity)
export const mathSupportManifestHash = canonicalHash({
  ageBands, scenarioProtocols, toolCatalog, adapters, studentForms, adultForms, studentScales, adultScales, reportRules, supportActions,
})

export function getMathSupportProfile(key: string) {
  return profilesById.get(key)
}

export function getMathSupportTool(id: string): MathSupportTool {
  const tool = toolsById.get(id)
  if (!tool) throw new Error(`Unknown math support tool: ${id}`)
  return tool
}

export function getMathSupportExposure(id: string) {
  return exposureByTool.get(id)
}

export function listMathSupportProfiles() {
  return Array.from(profilesById.values())
}

export function mathSupportBandForGrade(grade: number | 'PRESCHOOL') {
  if (grade === 'PRESCHOOL') return 'K' as const
  const row = ageBands.bands.find(band => band.gradeMin != null && band.gradeMax != null
    && Number.isInteger(grade) && grade >= band.gradeMin && grade <= band.gradeMax)
  return row ? bandSchema.parse(row.key) : null
}
