import type { Prisma } from '@prisma/client'
import { canonicalHash } from '../assessment-runtime/canonical'
import { resolveEducationProductMemberScope } from '../organization/educationProductAccess'
import { StudentDevelopmentError, type StudentDevelopmentPlan } from './plans'

type Tx = Prisma.TransactionClient
type PilotScope = { organizationId: string; subjectId: string; episodeId: string }

export function assertDevelopmentPilotUse(plan: StudentDevelopmentPlan, context: {
  entry: string; use: string; isolatedApprovedPilot: boolean; supportOwnerVerified: boolean; professionalReasonVerified: boolean
}) {
  if (plan.maturity === 'HOLD' || context.entry !== plan.defaultEntry || !context.isolatedApprovedPilot
    || context.use !== 'POST_ENROLLMENT_SUPPORT') throw new StudentDevelopmentError('PILOT_ONLY')
  if (plan.requiresSupportOwner && !context.supportOwnerVerified) throw new StudentDevelopmentError('NO_SUPPORT_OWNER')
  if (plan.requiresProfessionalReason && !context.professionalReasonVerified) throw new StudentDevelopmentError('REPORT_RESTRICTED')
}

type EpisodeScope = { organizationId?: string; subjectId: string; episodeId: string }

export async function assertDevelopmentEpisode(tx: Tx, scope: EpisodeScope) {
  const schools = await tx.$queryRaw<{ organizationId: string }[]>`
    SELECT c.organization_id AS "organizationId"
    FROM assessment_episodes e
    LEFT JOIN organization_episode_allocations a ON e.course_id IS NULL AND a.assessment_episode_id = e.id
    LEFT JOIN campus_activity_runs ar ON ar.run_id = a.run_id AND ar.organization_id = a.organization_id
    JOIN courses c ON c.id = COALESCE(e.course_id, ar.course_id) AND c.course_type = 'CAMPUS_ACTIVITY'
    JOIN organizations o ON o.id = c.organization_id AND o.status = 'ACTIVE' AND o.product_domain = 'SCHOOL'
    WHERE e.id = ${scope.episodeId} AND e.subject_user_id = ${scope.subjectId}
    LIMIT 2
  `
  const organizationId = schools[0]?.organizationId
  if (schools.length !== 1 || (scope.organizationId !== undefined && scope.organizationId !== organizationId)) {
    throw new StudentDevelopmentError('REPORT_RESTRICTED')
  }
  const member = await resolveEducationProductMemberScope({
    actorUserId: scope.subjectId, organizationId, product: 'HUISCHOOL',
  }, tx)
  if (!member) throw new StudentDevelopmentError('REPORT_RESTRICTED')
  return organizationId
}

type ConsentPair = { studentConsentId: string; guardianConsentId: string } | { studentConsentId?: never; guardianConsentId?: never }

export async function assertDevelopmentConsents(tx: Tx, scope: EpisodeScope & ConsentPair & {
  consentVersion: string
  disclosureHash: string
  purpose: StudentDevelopmentPlan['purpose']
  researchProjectId?: string
}, now = new Date(), missingPairCode: 'CONSENT_MISSING' | 'REPORT_RESTRICTED' = 'CONSENT_MISSING') {
  const organizationId = await assertDevelopmentEpisode(tx, scope)
  const purpose = scope.researchProjectId ? `student-development:research:${scope.researchProjectId}:${scope.episodeId}`
    : `student-development:${scope.purpose}:${scope.episodeId}`
  const rows = await tx.assessmentAttemptConsent.findMany({
    where: {
      ...(scope.studentConsentId !== undefined ? { id: { in: [scope.studentConsentId, scope.guardianConsentId] } } : {}),
      subjectUserId: scope.subjectId, purpose, visibilityScope: `student-development:${organizationId}:${scope.disclosureHash}`,
      consentVersion: scope.consentVersion, acceptedAt: { lte: now }, revokedAt: null, supersedingConsent: null,
      respondentType: { in: ['SELF', 'PARENT'] },
    },
    select: { id: true, respondentType: true, respondentUserId: true, priorConsent: { select: { revokedAt: true } } },
    take: 3,
  })
  const student = rows.find(row => row.respondentType === 'SELF')
  const parent = rows.find(row => row.respondentType === 'PARENT')
  if (rows.length !== 2 || !student || !parent) throw new StudentDevelopmentError(missingPairCode)
  if (!/^[a-f0-9]{64}$/.test(scope.disclosureHash) || rows.some(row => row.priorConsent?.revokedAt)
    || (scope.studentConsentId !== undefined && (student.id !== scope.studentConsentId || parent.id !== scope.guardianConsentId))
    || student.respondentUserId !== scope.subjectId || !parent.respondentUserId || parent.respondentUserId === scope.subjectId) {
    throw new StudentDevelopmentError('CONSENT_MISSING')
  }
  const relationship = await tx.parentStudentRelationship.findFirst({
    where: { parentUserId: parent.respondentUserId, studentUserId: scope.subjectId,
      status: 'ACTIVE', approvedAt: { lte: now }, revokedAt: null,
      parent: { role: 'PARENT', accountDomain: 'SCHOOL', isActive: true, isFrozen: false,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } },
    select: { id: true },
  })
  if (!relationship) throw new StudentDevelopmentError('CONSENT_MISSING')
}

/** Compare and claim in the caller's START transaction. The calendar must come from the approved school configuration. */
export async function guardDevelopmentAnnualUse(tx: Tx, scope: PilotScope & {
  schoolYearId: string; mode: 'CHECK_ASSIGNMENT' | 'CLAIM_START'
}) {
  if (!scope.schoolYearId.trim()) throw new StudentDevelopmentError('ANNUAL_LIMIT')
  await assertDevelopmentEpisode(tx, scope)
  const command = 'student-development.universal-mental-health.start'
  const id = canonicalHash([command, scope.organizationId, scope.subjectId, scope.schoolYearId])
  const episodeHash = canonicalHash([id, scope.episodeId])
  if (scope.mode === 'CLAIM_START') {
    const inserted = await tx.$executeRaw`
      INSERT INTO organization_command_receipts
        (id, actor_user_id, organization_id, command_key, payload_hash, response)
      VALUES (${id}, ${scope.subjectId}, ${scope.organizationId}, ${command + ':' + id}, ${episodeHash}, '{}'::jsonb)
      ON CONFLICT (id) DO NOTHING
    `
    if (inserted) return
  }
  const receipt = await tx.organizationCommandReceipt.findUnique({
    where: { id }, select: { actorUserId: true, organizationId: true, payloadHash: true },
  })
  if (!receipt && scope.mode === 'CHECK_ASSIGNMENT') return
  if (receipt?.actorUserId !== scope.subjectId || receipt.organizationId !== scope.organizationId
    || receipt.payloadHash !== episodeHash) throw new StudentDevelopmentError('ANNUAL_LIMIT')
}

/** A professional assignment and current School authority must both exist before sensitive case detail is read. */
export async function assertDevelopmentProfessionalDetail(tx: Tx, scope: PilotScope & {
  actorId: string
  // Reviewed, current case assignment from the calling School service, never the request.
  authorizedCaseOwnerId: string | null
  mfaVerified: boolean
}) {
  if (!scope.mfaVerified || scope.actorId !== scope.authorizedCaseOwnerId) throw new StudentDevelopmentError('REPORT_RESTRICTED')
  await assertDevelopmentEpisode(tx, scope)
  const member = await resolveEducationProductMemberScope({
    actorUserId: scope.actorId, organizationId: scope.organizationId, product: 'HUISCHOOL', requiredCapability: 'PSYCHOLOGY_STAFF',
  }, tx)
  if (!member) throw new StudentDevelopmentError('REPORT_RESTRICTED')
}
