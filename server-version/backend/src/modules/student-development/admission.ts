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

export async function assertDevelopmentEpisode(tx: Tx, scope: PilotScope) {
  const episode = await tx.assessmentEpisode.findUnique({
    where: { id: scope.episodeId },
    select: { subjectUserId: true, courseId: true },
  })
  const linked = episode && !episode.courseId ? await tx.$queryRaw<{ courseId: string }[]>`
    SELECT ar.course_id AS "courseId"
    FROM organization_episode_allocations allocation
    JOIN campus_activity_runs ar ON ar.run_id = allocation.run_id AND ar.organization_id = allocation.organization_id
    WHERE allocation.assessment_episode_id = ${scope.episodeId} AND allocation.organization_id = ${scope.organizationId}
    LIMIT 2
  ` : []
  const courseId = episode?.courseId ?? (linked.length === 1 ? linked[0].courseId : null)
  const course = courseId
    ? await tx.course.findFirst({
      where: {
        id: courseId, courseType: 'CAMPUS_ACTIVITY', organizationId: scope.organizationId,
        organization: { status: 'ACTIVE', productDomain: 'SCHOOL' },
      },
      select: { id: true },
    }) : null
  if (episode?.subjectUserId !== scope.subjectId || !course) {
    throw new StudentDevelopmentError('REPORT_RESTRICTED')
  }
  const member = await resolveEducationProductMemberScope({
    actorUserId: scope.subjectId, organizationId: scope.organizationId, product: 'HUISCHOOL',
  }, tx)
  if (!member) throw new StudentDevelopmentError('REPORT_RESTRICTED')
}

export async function assertDevelopmentConsents(tx: Tx, scope: PilotScope & {
  studentConsentId: string
  guardianConsentId: string
  consentVersion: string
  // Digest of the approved text and scope (retention, roles, purposes and withdrawal).
  disclosureHash: string
  purpose: StudentDevelopmentPlan['purpose']
  researchProjectId?: string
}, now = new Date()) {
  await assertDevelopmentEpisode(tx, scope)
  const purpose = scope.researchProjectId ? `student-development:research:${scope.researchProjectId}:${scope.episodeId}`
    : `student-development:${scope.purpose}:${scope.episodeId}`
  const visibilityScope = `student-development:${scope.organizationId}:${scope.disclosureHash}`
  const rows = await tx.assessmentAttemptConsent.findMany({
    where: { id: { in: [scope.studentConsentId, scope.guardianConsentId] } },
    include: { supersedingConsent: { select: { id: true } }, priorConsent: { select: { revokedAt: true } } },
  })
  const student = rows.find(row => row.id === scope.studentConsentId)
  const parent = rows.find(row => row.id === scope.guardianConsentId)
  if (rows.length !== 2 || !student || !parent || !/^[a-f0-9]{64}$/.test(scope.disclosureHash)
    || !rows.every(row => row.subjectUserId === scope.subjectId && row.purpose === purpose
      && row.visibilityScope === visibilityScope && row.consentVersion === scope.consentVersion
      && row.acceptedAt && row.acceptedAt <= now && !row.revokedAt && !row.supersedingConsent && !row.priorConsent?.revokedAt)
    || student.respondentType !== 'SELF' || student.respondentUserId !== scope.subjectId
    || parent.respondentType !== 'PARENT' || !parent.respondentUserId || parent.respondentUserId === scope.subjectId) {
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
