import { z } from 'zod'
import { EXACT_VERSION } from '../assessment-bundle/schema'
import { canonicalHash, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import source from './protocols.json'

export const developmentBand = z.enum(['G46', 'G79', 'G1012'])
export const developmentSubject = z.enum([
  'general', 'mathematics', 'chinese', 'english', 'physics', 'chemistry', 'biology', 'science', 'technology',
])
export const developmentRole = z.enum(['student', 'teacher', 'parent', 'school_proctor', 'psychologist_or_authorized_reviewer'])
const key = z.string().regex(/^[A-Z][A-Z_0-9]*$/)
const version = z.string().regex(EXACT_VERSION)

const slotSchema = z.object({
  logicalTool: z.string().regex(/^[a-zA-Z][a-zA-Z_0-9]*$/),
  family: z.enum(['COGNITIVE', 'SCALE', 'SITUATIONAL', 'FORM_SECTION']),
  phase: z.string().min(1),
  mode: z.enum(['standard', 'research']),
  requiredForReport: z.boolean(),
  form: z.enum(['fixed', 'seeded_A_B']),
  administration: developmentRole,
  maxSec: z.number().int().positive(),
  notes: z.string(),
}).strict()

const declaration = z.object({
  planKey: key,
  version,
  title: z.string().min(1),
  purpose: z.enum([
    'DEVELOPMENT', 'RESEARCH_OR_DEVELOPMENT', 'UNIVERSAL_MENTAL_HEALTH', 'INDIVIDUAL_SUPPORT',
    'SOCIAL_EMOTIONAL_EDUCATION', 'PROFESSIONAL_SAFETY_WORKFLOW',
  ]),
  defaultEntry: z.literal('SCHOOL'),
  maturity: z.enum(['DRAFT_PILOT', 'HOLD']),
  band: z.array(developmentBand).nonempty(),
  subjects: z.array(developmentSubject).nonempty(),
  slots: z.array(slotSchema),
  phasePolicy: z.string().optional(),
  visit: z.union([z.literal(1), z.literal(2)]).optional(),
  domain: z.enum(['S', 'N']).optional(),
  linkedPlan: key.optional(),
  earliestHours: z.literal(20).optional(),
  latestHours: z.literal(36).optional(),
  annualLimit: z.literal(1).optional(),
  requiresSupportOwner: z.literal(true).optional(),
  requiresProfessionalReason: z.literal(true).optional(),
  noHealthLink: z.literal(true).optional(),
  blocked: z.array(z.string()).nonempty().optional(),
}).strict().superRefine((plan, context) => {
  if ((plan.maturity === 'HOLD') !== Boolean(plan.blocked)
      || (plan.maturity === 'HOLD') !== (plan.slots.length === 0)
      || (plan.annualLimit === 1) !== (plan.purpose === 'UNIVERSAL_MENTAL_HEALTH')) {
    context.addIssue({ code: 'custom', message: '方案状态、内容或年度约束不一致' })
  }
})

export type StudentDevelopmentPlan = z.infer<typeof declaration>
export type StudentDevelopmentSlot = z.infer<typeof slotSchema>
const manifest = z.object({
  schemaVersion: z.literal(1),
  baseline: z.string().regex(/^[a-f0-9]{40}$/),
  defaultState: z.literal('DRAFT_PILOT'),
  noAdmissionOrAutoDiagnosis: z.literal(true),
  allConsentRequired: z.literal(true),
  preciseBinding: z.string().min(1),
  plans: z.array(declaration).nonempty(),
  selectors: z.record(z.string(), z.unknown()),
}).strict().parse(source)

export const developmentManifestV1 = retainImmutableCanonicalValue(manifest)
export const studentDevelopmentManifest = developmentManifestV1
export const studentDevelopmentManifestHash = canonicalHash(studentDevelopmentManifest)

export const studentDevelopmentSelection = z.object({
  planKey: key, version, band: developmentBand, subject: developmentSubject, role: developmentRole,
}).strict()
export type StudentDevelopmentSelection = z.infer<typeof studentDevelopmentSelection>

type PlanBlocker = 'PLAN_UNAVAILABLE' | 'AGE_UNSUPPORTED' | 'SUBJECT_UNSUPPORTED' | 'ROLE_UNSUPPORTED'
export class StudentDevelopmentError extends Error {
  constructor(public readonly code: PlanBlocker | 'REFERENCE_MISMATCH' | 'CONSENT_MISSING' |
    'ANNUAL_LIMIT' | 'NO_SUPPORT_OWNER' | 'REPORT_RESTRICTED' | 'PILOT_ONLY') {
    super(code)
  }
}

export function selectStudentDevelopmentPlan(selection: StudentDevelopmentSelection, manifest = studentDevelopmentManifest) {
  const plan = manifest.plans.find(row =>
    row.planKey === selection.planKey && row.version === selection.version)
  if (!plan) throw new StudentDevelopmentError('PLAN_UNAVAILABLE')
  if (!plan.band.includes(selection.band)) throw new StudentDevelopmentError('AGE_UNSUPPORTED')
  if (!plan.subjects.includes(selection.subject)) throw new StudentDevelopmentError('SUBJECT_UNSUPPORTED')

  const slots = plan.slots.flatMap((slot, index) => slot.administration === selection.role
    ? [{ ...slot, position: index, slotKey: `slot_${index + 1}` }]
    : [])
  if (plan.maturity !== 'HOLD' && slots.length === 0) throw new StudentDevelopmentError('ROLE_UNSUPPORTED')
  return { plan, slots }
}

export function listStudentDevelopmentPlans() {
  return studentDevelopmentManifest.plans.map(plan => ({
    planKey: plan.planKey,
    version: plan.version,
    title: plan.title,
    purpose: plan.purpose,
    maturity: plan.maturity,
    band: plan.band,
    subjects: plan.subjects,
    roles: [...new Set(plan.slots.map(slot => slot.administration))],
    annualLimit: plan.annualLimit ?? null,
    blockers: plan.blocked ?? ['PILOT_ONLY'],
  }))
}
