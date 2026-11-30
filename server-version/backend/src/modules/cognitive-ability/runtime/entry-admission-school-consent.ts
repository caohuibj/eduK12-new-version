import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { createAttemptConsent } from '../../assessment-identity/identity'
import { currentRunPopulationAuthoritySql } from '../../assessment-run/currentPopulationAuthority'
import { educationCompositionTrackIdentitySql } from '../../assessment-run/educationCompositionIdentitySql'
import { lockExecutionEnvelope, toStartAuthorityKnownEnvelope } from '../../assessment-run/startClaim'
import { assertCurrentRunStartAuthority } from '../../assessment-run/startAuthority'
import { RunStartAdmissionError } from '../../assessment-run/startAdmission'
import {
  cognitiveAbilitySchoolConsentAcceptedAction, cognitiveAbilitySchoolConsentPurpose, cognitiveAbilitySchoolConsentScope,
  cognitiveAbilitySchoolConsentVersion,
} from '../contract/school-consent'
import { readCognitiveAbilityStandaloneConsentVersions } from './entry-admission-consent'

type Tx = Prisma.TransactionClient
type Actor = { userId: string; accountDomain?: string; role?: string }
type Path = { organizationId: string; courseId: string; runId: string; executionId: string }
type Row = Path & {
  activityTitle: string; runTitle: string; versionId: string; assignmentId: string; subjectId: string
  role: 'STUDENT' | 'GUARDIAN'; relationshipId: string | null; subjectLabel: string | null
  canAccept: boolean; priorChoice: boolean
}
type Action = 'ACCEPT' | 'DECLINE' | 'WITHDRAW'

function inaccessible(): never {
  throw new RunStartAdmissionError('RUN_EXECUTION_NOT_FOUND', '测评任务不可访问', 404)
}

function eligibleActor(actor: Actor) {
  return actor.accountDomain === 'SCHOOL' && (actor.role === 'STUDENT' || actor.role === 'PARENT')
}

async function readEligibleRows(tx: Tx, actor: Actor, path?: Path, accepting = true, locking = false, after?: string) {
  if (!eligibleActor(actor)) return { rows: [], nextCursor: null }
  const student = actor.role === 'STUDENT'
  const exact = path ? Prisma.sql`AND e.id=${path.executionId} AND e.run_id=${path.runId}
    AND e.organization_id=${path.organizationId} AND ar.course_id=${path.courseId}` : Prisma.empty
  const eligibleRun = Prisma.sql`a.status='OPEN' AND r.status='PUBLISHED'
      AND e.status IN ('ASSIGNED','STARTED')
      AND ${currentRunPopulationAuthoritySql(Prisma.sql`e.id`, 'COLLECTION', 'CAMPUS_ONLY')}`
  const role = student ? 'STUDENT' : 'GUARDIAN'
  const priorChoice = Prisma.sql`EXISTS (
    SELECT 1 FROM assessment_attempt_consents consent
    WHERE consent.subject_user_id=subject.user_id AND consent.respondent_user_id=actor.id
      AND consent.respondent_type=${student ? 'SELF' : 'PARENT'}
      AND consent.consent_version=${cognitiveAbilitySchoolConsentVersion}
      AND consent.visibility_scope=${cognitiveAbilitySchoolConsentScope}
      AND consent.purpose=('cognitive_ability_school_participation_v1:' || e.relational_assignment_id)
  )`
  const pageSize = 100
  const rows = await tx.$queryRaw<Row[]>`
    SELECT e.organization_id AS "organizationId", ar.course_id AS "courseId", e.run_id AS "runId", e.id AS "executionId",
      ${priorChoice} AS "priorChoice", course.title AS "activityTitle", r.name AS "runTitle", e.relational_assignment_id AS "assignmentId",
      subject.user_id AS "subjectId", ${role}::text AS role,
      ${student ? Prisma.sql`NULL::text` : Prisma.sql`link.id`} AS "relationshipId",
      ${student ? Prisma.sql`NULL::text` : Prisma.sql`COALESCE(NULLIF(child.nickname,''),child.username)`} AS "subjectLabel",
      (${eligibleRun} AND e.status='ASSIGNED' AND (r.intake_deadline IS NULL OR r.intake_deadline>statement_timestamp())) AS "canAccept",
      t.frozen_resource_policy#>>'{educationComposition,origin,versionId}' AS "versionId"
    FROM assessment_run_actor_snapshots subject
    JOIN assessment_run_executions e ON e.subject_actor_snapshot_id=subject.id AND e.run_id=subject.run_id
    JOIN users actor ON actor.id=${actor.userId} AND actor.account_domain='SCHOOL'
      AND actor.role::text=${actor.role!} AND actor.is_active AND NOT actor.is_frozen AND NOT actor.must_change_password
      AND (actor.expires_at IS NULL OR actor.expires_at>statement_timestamp())
    ${student ? Prisma.empty : Prisma.sql`JOIN parent_student_relationships link
      ON link.parent_user_id=actor.id AND link.student_user_id=subject.user_id
        AND link.status='ACTIVE' AND link.approved_at<=statement_timestamp() AND link.revoked_at IS NULL
      JOIN users child ON child.id=subject.user_id`}
    JOIN assessment_runs r ON r.id=e.run_id AND r.organization_id=e.organization_id
    JOIN campus_activity_runs ar ON ar.run_id=r.id AND ar.organization_id=r.organization_id
    JOIN campus_activities a ON a.course_id=ar.course_id AND a.organization_id=ar.organization_id
    JOIN courses course ON course.id=a.course_id AND course.organization_id=a.organization_id
    JOIN assessment_run_tracks t ON t.id=e.track_id AND t.run_id=r.id AND t.organization_id=r.organization_id
    WHERE subject.actor_role='STUDENT' AND e.relational_assignment_id IS NOT NULL
      ${student ? Prisma.sql`AND subject.user_id=actor.id` : Prisma.empty}
      ${exact}
      ${after ? Prisma.sql`AND e.id>${after}` : Prisma.empty}
      AND t.frozen_resource_policy#>>'{educationComposition,origin,variantKey}' IN ('STUDENT:SELF','STUDENT:TEACHER_REPORT')
      AND ${educationCompositionTrackIdentitySql({track: Prisma.sql`t`, organizationId: Prisma.sql`r.organization_id`, product:'SCHOOL'})}
      ${accepting ? Prisma.sql`AND ((${eligibleRun}) OR ${priorChoice})` : Prisma.empty}
    ORDER BY e.id LIMIT ${path ? 2 : pageSize + 1}
    ${path && locking ? student ? Prisma.sql`FOR SHARE OF actor` : Prisma.sql`FOR SHARE OF actor,link` : Prisma.empty}
  `
  const page = path ? rows : rows.slice(0, pageSize)
  const eligible = await readCognitiveAbilityStandaloneConsentVersions(tx, 'SCHOOL', page.map(row => row.versionId))
  return {
    rows: page.filter(row => row.priorChoice || eligible.has(row.versionId)),
    nextCursor: rows.length > pageSize ? page[pageSize - 1].executionId : null,
  }
}

function participationStatus(rows: Array<{ acceptedAt: Date | null; revokedAt: Date | null }>) {
  const [row] = rows
  if (!row) return 'PENDING' as const
  return rows.length === 1 && row.acceptedAt && !row.revokedAt ? 'ACCEPTED' as const : 'WITHDRAWN' as const
}

export async function readCognitiveAbilitySchoolParticipation(tx: Tx, actor: Actor, after?: string) {
  const { rows, nextCursor } = await readEligibleRows(tx, actor, undefined, true, false, after)
  const purposes = rows.map(row => cognitiveAbilitySchoolConsentPurpose(row.assignmentId))
  const consents = purposes.length ? await tx.assessmentAttemptConsent.findMany({
    where: { respondentUserId: actor.userId, purpose: { in: purposes }, consentVersion: cognitiveAbilitySchoolConsentVersion,
      visibilityScope: cognitiveAbilitySchoolConsentScope },
    select: { subjectUserId: true, purpose: true, acceptedAt: true, revokedAt: true },
  }) : []
  return { nextCursor, items: rows.map(row => {
    const { organizationId, courseId, runId, executionId, activityTitle, runTitle, role, subjectLabel } = row
    const status = participationStatus(consents.filter(consent => consent.subjectUserId === row.subjectId
      && consent.purpose === cognitiveAbilitySchoolConsentPurpose(row.assignmentId)))
    return { organizationId, activityId: courseId, runId, executionId, activityTitle, runTitle, role, subjectLabel, status,
      canAccept: status === 'PENDING' && row.canAccept, canWithdraw: status === 'ACCEPTED',
      purpose: 'CONTROLLED_COGNITIVE_ASSESSMENT' as const, visibility: 'ASSIGNED_ASSESSMENT_TEAM' as const,
      consentVersion: cognitiveAbilitySchoolConsentVersion,
    }
  }) }
}

export async function recordCognitiveAbilitySchoolParticipation(
  tx: Tx, input: Path & { actor: Actor; action: Action; consentVersion: typeof cognitiveAbilitySchoolConsentVersion },
) {
  const { actor, action, executionId, organizationId } = input
  if (input.consentVersion !== cognitiveAbilitySchoolConsentVersion) return inaccessible()
  // Check actor and exact School path before taking the same execution lock as START.
  if ((await readEligibleRows(tx, actor, input, false)).rows.length !== 1) return inaccessible()
  const envelope = await lockExecutionEnvelope(tx, executionId)
  const { rows } = await readEligibleRows(tx, actor, input, false, true)
  const [row] = rows
  if (rows.length !== 1 || row.assignmentId !== envelope.relationalAssignmentId) return inaccessible()
  const purpose = cognitiveAbilitySchoolConsentPurpose(row.assignmentId)
  const respondentType: 'SELF' | 'PARENT' = row.role === 'STUDENT' ? 'SELF' : 'PARENT'
  const where = { purpose, subjectUserId: row.subjectId, respondentUserId: actor.userId, respondentType,
    consentVersion: cognitiveAbilitySchoolConsentVersion, visibilityScope: cognitiveAbilitySchoolConsentScope }
  const current = await tx.assessmentAttemptConsent.findMany({ where, select: { id: true, acceptedAt: true, revokedAt: true } })
  const status = participationStatus(current)
  if ((action === 'ACCEPT' && status === 'ACCEPTED') || (action !== 'ACCEPT' && status === 'WITHDRAWN')) {
    return { status }
  }
  const now = new Date()
  if (action === 'ACCEPT' && (status !== 'PENDING' || !row.canAccept)) {
    throw new RunStartAdmissionError('RUN_CONSENT_REQUIRED', '本次参与选择已关闭', 403)
  }
  if (action === 'ACCEPT') {
    await assertCurrentRunStartAuthority(tx, executionId, { accountMode: 'DETECT_EDUCATION_LIBRARY',
      productScope: 'CAMPUS_ONLY', knownEnvelope: toStartAuthorityKnownEnvelope(envelope) })
  }
  let consentId: string
  if (status === 'PENDING') {
    const consent = createAttemptConsent({ ...where, acceptedAt: action === 'ACCEPT' ? now.toISOString() : null })
    consentId = consent.consentId
    await tx.assessmentAttemptConsent.create({ data: { ...where, id: consentId, consentHash: consent.consentHash,
      shareTargetsJson: [], acceptedAt: action === 'ACCEPT' ? now : null, revokedAt: action === 'ACCEPT' ? null : now,
    } })
  } else {
    consentId = current[0].id
    await tx.assessmentAttemptConsent.update({ where: { id: consentId }, data: { revokedAt: now } })
  }
  const auditId = action === 'ACCEPT' ? consentId : randomUUID()
  await tx.organizationGovernanceAudit.create({ data: {
    id: auditId, domainEventId: auditId, organizationId, actorUserId: actor.userId,
    action: action === 'ACCEPT' ? cognitiveAbilitySchoolConsentAcceptedAction : 'COGNITIVE_ABILITY_SCHOOL_PARTICIPATION_WITHDRAWN',
    targetType: 'AssessmentRunExecution', targetId: executionId,
    payload: { assignmentId: row.assignmentId, consentId, relationshipId: row.relationshipId },
  } })
  return { status: action === 'ACCEPT' ? 'ACCEPTED' as const : 'WITHDRAWN' as const }
}
