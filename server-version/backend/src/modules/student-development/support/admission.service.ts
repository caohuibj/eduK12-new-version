import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { decryptCompactField, encryptCompactField } from '../../assessment-runtime/compact-field-codec'
import { loadCompositePublicationPlan, type CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { resolveEducationProductMemberScope } from '../../organization/educationProductAccess'
import { assertDevelopmentConsents, assertDevelopmentPilotUse, guardDevelopmentAnnualUse } from '../admission'
import { selectStudentDevelopmentPlan, StudentDevelopmentError, studentDevelopmentManifest, studentDevelopmentManifestHash,
  studentDevelopmentSelection } from '../plans'
import { isStudentDevelopmentStepIdentity } from '../step-identity'
import { supportDeadlines, supportPlanKey, supportPolicySchema, type SupportPlanKey, type SupportPolicy } from './policy'

const id = z.string().min(1).max(160)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const maxBytes = 128 * 1024
const authoritySchema = z.object({
  studentConsentId: id, guardianConsentId: id, professionalReason: z.string().trim().min(1).max(800).optional(),
}).strict()
export const supportCaseInput = authoritySchema.extend({
  organizationId: id, subjectId: id, episodeId: id, schoolYearId: id, publicationHash: hash,
}).strict()
export const supportPolicyInput = z.object({ organizationId: id, policy: supportPolicySchema }).strict()

type Tx = Prisma.TransactionClient
type Code = 'PILOT_ONLY' | 'REPORT_RESTRICTED' | 'NO_SUPPORT_OWNER' | 'REFERENCE_MISMATCH' | 'ANNUAL_LIMIT'
const harmPlans = new Set(['stu_school_wellbeing_v1', 'stu_school_context_v1', 'stu_support_function_t_v1', 'stu_support_function_p_v1'])
const developmentScales = new Set(studentDevelopmentManifest.plans.flatMap(plan => plan.slots
  .filter(slot => slot.family === 'SCALE').map(slot => slot.logicalTool)))
export const stopSupport = (code: Code): never => { throw new StudentDevelopmentError(code) }

export function studentDevelopmentRehearsalAvailable() {
  let url: URL
  try { url = new URL(process.env.DATABASE_URL ?? '') } catch { return false }
  const named = /(?:test|ci)/i.test(url.pathname) || (process.env.CI === 'true' && url.pathname === '/ptool')
  return process.env.NODE_ENV === 'test' && process.env.STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL === 'true'
    && ['127.0.0.1', 'localhost'].includes(url.hostname) && named
}

export function assertSupportRehearsal() {
  if (!studentDevelopmentRehearsalAvailable()) return stopSupport('PILOT_ONLY')
}

function supportDeclaration(publication: CompositePublicationPlanV1) {
  const binding = publication.studentDevelopment
  if (!binding || binding.declarationHash !== studentDevelopmentManifestHash || !supportPlanKey.safeParse(binding.planKey).success)
    return stopSupport('REFERENCE_MISMATCH')
  const { declarationHash: _, ...scope } = binding
  const selection = studentDevelopmentSelection.safeParse(scope)
  if (!selection.success) return stopSupport('REFERENCE_MISMATCH')
  const { plan, slots } = selectStudentDevelopmentPlan(selection.data)
  if (slots.length !== publication.slots.length || slots.some((slot, i) => {
    const frozen = publication.slots[i]
    return slot.slotKey !== frozen.slotKey || slot.family !== frozen.unitType
      || (frozen.unitType === 'SCALE' && slot.logicalTool !== frozen.instrumentKey)
  })) return stopSupport('REFERENCE_MISMATCH')
  return plan
}

export async function assertSupportOfficer(tx: Tx, organizationId: string, actorId: string) {
  if (!await resolveEducationProductMemberScope({ actorUserId: actorId, organizationId, product: 'HUISCHOOL',
    requiredCapability: 'PSYCHOLOGY_STAFF' }, tx)) return stopSupport('NO_SUPPORT_OWNER')
}

export async function saveRehearsalPolicy(tx: Tx, actorId: string, input: z.infer<typeof supportPolicyInput>, now = new Date()) {
  assertSupportRehearsal()
  const { policy, organizationId } = input
  const admin = await resolveEducationProductMemberScope({ actorUserId: actorId, organizationId, product: 'HUISCHOOL' }, tx)
  if (!admin?.productAdmin) return stopSupport('REPORT_RESTRICTED')
  await assertSupportOfficer(tx, organizationId, policy.ownerId)
  await assertSupportOfficer(tx, organizationId, policy.backupId)
  supportDeadlines(policy, now)
  const policyHash = canonicalHash(policy)
  const since = new Date(policy.yearBeginsAt), until = new Date(policy.yearEndsAt)
  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`
  const overlap = await tx.$queryRaw<{ key: string; hash: string }[]>`
    SELECT school_year_id AS key, policy_hash AS hash FROM student_development_support_policies
    WHERE organization_id = ${organizationId}
      AND (school_year_id = ${policy.schoolYearId} OR (begins_at < ${until} AND ends_at > ${since}))
  `
  if (overlap.some(row => row.key !== policy.schoolYearId || row.hash !== policyHash)) return stopSupport('REFERENCE_MISMATCH')
  if (!overlap.length) {
    await tx.$executeRaw`
      INSERT INTO student_development_support_policies
        (organization_id, school_year_id, begins_at, ends_at, policy_hash, policy_cipher, prepared_by_id)
      VALUES (${organizationId}, ${policy.schoolYearId}, ${since}, ${until},
        ${policyHash}, ${encryptCompactField(policy, maxBytes)}, ${actorId})
    `
  }
  return { schoolYearId: policy.schoolYearId, policyHash }
}

async function loadPolicy(tx: Tx, organizationId: string, schoolYearId: string) {
  const [row] = await tx.$queryRaw<{ hash: string; cipher: string }[]>`
    SELECT policy_hash AS hash, policy_cipher AS cipher FROM student_development_support_policies
    WHERE organization_id = ${organizationId} AND school_year_id = ${schoolYearId}
  `
  if (!row) return stopSupport('NO_SUPPORT_OWNER')
  const policy = supportPolicySchema.parse(decryptCompactField(row.cipher, maxBytes))
  if (canonicalHash(policy) !== row.hash || policy.schoolYearId !== schoolYearId) return stopSupport('REFERENCE_MISMATCH')
  return { policy, policyHash: row.hash }
}

export async function prepareSupportCase(tx: Tx, actorId: string, input: z.infer<typeof supportCaseInput>, now = new Date()) {
  assertSupportRehearsal()
  const { organizationId, episodeId, subjectId, schoolYearId, publicationHash } = input
  const { policy, policyHash } = await loadPolicy(tx, organizationId, schoolYearId)
  const publication = await loadCompositePublicationPlan(publicationHash, publicTemplatesForDatabase(tx))
  const plan = supportDeclaration(publication)
  const planKey = supportPlanKey.parse(plan.planKey)
  if (planKey === 'H_A') {
    const admin = await resolveEducationProductMemberScope({ actorUserId: actorId, organizationId, product: 'HUISCHOOL' }, tx)
    if (!admin?.productAdmin || input.professionalReason) return stopSupport('REPORT_RESTRICTED')
  } else if (actorId !== policy.ownerId) return stopSupport('REPORT_RESTRICTED')
  if ([policy.ownerId, policy.backupId].includes(subjectId)) return stopSupport('REPORT_RESTRICTED')
  await assertSupportOfficer(tx, organizationId, policy.ownerId)
  await assertSupportOfficer(tx, organizationId, policy.backupId)
  const authority = authoritySchema.parse({ studentConsentId: input.studentConsentId, guardianConsentId: input.guardianConsentId,
    ...(input.professionalReason ? { professionalReason: input.professionalReason } : {}) })
  assertDevelopmentPilotUse(plan, { entry: 'SCHOOL', use: 'POST_ENROLLMENT_SUPPORT', isolatedApprovedPilot: true,
    supportOwnerVerified: true, professionalReasonVerified: Boolean(authority.professionalReason) })
  supportDeadlines(policy, now)
  await assertDevelopmentConsents(tx, { organizationId, subjectId, episodeId, ...authority,
    purpose: plan.purpose, consentVersion: policy.consentVersion, disclosureHash: policy.disclosureHash }, now)
  if (planKey === 'H_A') await guardDevelopmentAnnualUse(tx, { organizationId, subjectId, episodeId, schoolYearId, mode: 'CHECK_ASSIGNMENT' })

  const wrote = await tx.$executeRaw`
    INSERT INTO student_development_support_cases
      (episode_id, organization_id, student_id, publication_hash, plan_key, plan_version, school_year_id, policy_hash, authority_cipher, owner_id, backup_id)
    VALUES (${episodeId}, ${organizationId}, ${subjectId}, ${publicationHash}, ${planKey}, ${plan.version}, ${schoolYearId},
      ${policyHash}, ${encryptCompactField(authority, maxBytes)}, ${policy.ownerId}, ${policy.backupId})
    ON CONFLICT (episode_id) DO NOTHING
  `
  if (!wrote) {
    const existing = await readSupportCase(tx, episodeId)
    if (existing.organizationId !== organizationId || existing.subjectId !== subjectId || existing.publicationHash !== publicationHash
      || existing.policyHash !== policyHash || canonicalHash(existing.authority) !== canonicalHash(authority))
      return stopSupport('REFERENCE_MISMATCH')
  }
  return { episodeId, planKey, policyHash, status: 'DRAFT_PILOT' as const }
}

type Case = {
  episodeId: string; organizationId: string; subjectId: string; publicationHash: string; planKey: SupportPlanKey; planVersion: string
  schoolYearId: string; policyHash: string; ownerId: string; backupId: string; authorityCipher: string
  status: 'OPEN' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'CLOSED' | 'TRANSFERRED' | null; revision: number;
  ackDueAt: Date | null; contactDueAt: Date | null; backupDueAt: Date | null; withdrawalRequested: boolean
}
export async function readSupportCase(tx: Tx, episodeId: string, lock = false) {
  const [row] = await tx.$queryRaw<Case[]>`
    SELECT episode_id AS "episodeId", organization_id AS "organizationId", student_id AS "subjectId",
      publication_hash AS "publicationHash", plan_key AS "planKey", plan_version AS "planVersion", school_year_id AS "schoolYearId",
      policy_hash AS "policyHash", authority_cipher AS "authorityCipher", owner_id AS "ownerId", backup_id AS "backupId",
      delivery_state AS status, revision, ack_due_at AS "ackDueAt", contact_due_at AS "contactDueAt", backup_due_at AS "backupDueAt",
      (withdrawal_requested_at IS NOT NULL) AS "withdrawalRequested"
    FROM student_development_support_cases WHERE episode_id = ${episodeId}
    ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}
  `
  if (!row) return stopSupport('PILOT_ONLY')
  const { policy, policyHash } = await loadPolicy(tx, row.organizationId, row.schoolYearId)
  if (row.policyHash !== policyHash || row.ownerId !== policy.ownerId || row.backupId !== policy.backupId)
    return stopSupport('REFERENCE_MISMATCH')
  return { ...row, policy, authority: authoritySchema.parse(decryptCompactField(row.authorityCipher, maxBytes)) }
}
export type AuthorizedSupportCase = Awaited<ReturnType<typeof readSupportCase>>

export async function assertCaseConsents(tx: Tx, row: AuthorizedSupportCase, now: Date) {
  const purpose = row.planKey === 'H_A' ? 'UNIVERSAL_MENTAL_HEALTH' : 'INDIVIDUAL_SUPPORT'
  await assertDevelopmentConsents(tx, { organizationId: row.organizationId, subjectId: row.subjectId, episodeId: row.episodeId,
    ...row.authority, purpose, consentVersion: row.policy.consentVersion, disclosureHash: row.policy.disclosureHash }, now)
}

export async function assertStudentDevelopmentStart(tx: Tx, input: {
  plan: CompositePublicationPlanV1; episodeId?: string | null; subjectId?: string | null; entry?: string; now?: Date
}) {
  const { plan, episodeId, subjectId, entry, now = new Date() } = input
  const draft = plan.studentDevelopment || plan.studentDevelopmentReport || plan.slots.some(slot =>
    slot.unitType === 'SCALE' ? developmentScales.has(slot.instrumentKey)
      : slot.unitType === 'COGNITIVE' && isStudentDevelopmentStepIdentity(
        slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion))
  if (!draft) return
  assertSupportRehearsal()
  if (!episodeId || !subjectId || entry !== 'SCHOOL') return stopSupport('PILOT_ONLY')
  if (plan.studentDevelopment) {
    const { declarationHash, ...identity } = plan.studentDevelopment
    const selection = studentDevelopmentSelection.safeParse(identity)
    if (declarationHash !== studentDevelopmentManifestHash || !selection.success) return stopSupport('REFERENCE_MISMATCH')
    if (selectStudentDevelopmentPlan(selection.data).plan.maturity === 'HOLD') return stopSupport('PILOT_ONLY')
  }
  const identified = supportPlanKey.safeParse(plan.studentDevelopment?.planKey).success
  const containsHealthScale = plan.slots.some(slot => slot.unitType === 'SCALE' && harmPlans.has(slot.instrumentKey))
  if (!identified && !containsHealthScale) return
  const declaration = supportDeclaration(plan)
  const row = await readSupportCase(tx, episodeId, true)
  if (row.publicationHash !== plan.publicationHash || row.subjectId !== subjectId || row.planKey !== declaration.planKey
    || row.planVersion !== declaration.version) return stopSupport('REFERENCE_MISMATCH')
  await assertCaseConsents(tx, row, now)
  await assertSupportOfficer(tx, row.organizationId, row.ownerId)
  await assertSupportOfficer(tx, row.organizationId, row.backupId)
  supportDeadlines(row.policy, now)
  if (row.planKey === 'H_A') await guardDevelopmentAnnualUse(tx, { organizationId: row.organizationId, subjectId,
    episodeId, schoolYearId: row.schoolYearId, mode: 'CLAIM_START' })
}
