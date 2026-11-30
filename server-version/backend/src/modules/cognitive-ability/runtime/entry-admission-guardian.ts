import type { Prisma } from '@prisma/client'
import { canonicalHash } from '../../assessment-runtime/canonical'
import type { CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { CognitiveAbilityAdmissionError } from '../contract/admission'
import type { CognitiveAbilityGuardianConsent } from '../contract/freeze'
import {
  cognitiveAbilitySchoolConsentAcceptedAction, cognitiveAbilitySchoolConsentPurpose, cognitiveAbilitySchoolConsentScope,
  cognitiveAbilitySchoolConsentVersion,
} from '../contract/school-consent'
import { readCognitiveAbilitySchoolExaminerGrant } from './entry-admission-roles'

const noConsent = (): never => { throw new CognitiveAbilityAdmissionError('CONSENT_REQUIRED') }

type SelfConsent = { purpose: string; visibilityScope: string; consentVersion: string }

export type CognitiveAbilitySchoolScope = {
  organizationId: string
  assignmentId: string
  executionId: string
  respondentId: string
}

export async function readCognitiveAbilitySchoolParticipationProof(tx: Prisma.TransactionClient, input: {
  scope: CognitiveAbilitySchoolScope; consentId: string; consentHash: string; subjectId: string; now: Date; role: 'SELF' | 'PARENT'
}) {
  const { scope, consentId, consentHash, subjectId, now, role } = input
  const self = role === 'SELF'
  const [current] = await tx.$queryRaw<Array<SelfConsent & { relationshipId: string | null }>>`
    SELECT c.purpose,c.visibility_scope AS "visibilityScope",c.consent_version AS "consentVersion",
      audit.payload->>'relationshipId' AS "relationshipId"
    FROM assessment_attempt_consents c
    JOIN organization_governance_audits audit ON audit.id=c.id AND audit.actor_user_id=c.respondent_user_id
      AND audit.organization_id=${scope.organizationId} AND audit.action=${cognitiveAbilitySchoolConsentAcceptedAction}
      AND audit.target_type='AssessmentRunExecution' AND audit.target_id=${scope.executionId}
      AND audit.payload->>'assignmentId'=${scope.assignmentId} AND audit.payload->>'consentId'=c.id
    JOIN assessment_run_executions e ON e.id=audit.target_id AND e.organization_id=audit.organization_id
      AND e.relational_assignment_id=${scope.assignmentId}
    JOIN assessment_run_actor_snapshots subject ON subject.id=e.subject_actor_snapshot_id AND subject.run_id=e.run_id
      AND subject.user_id=${subjectId} AND subject.actor_role='STUDENT'
    JOIN assessment_run_actor_snapshots respondent ON respondent.id=e.respondent_actor_snapshot_id AND respondent.run_id=e.run_id
      AND respondent.user_id=${scope.respondentId}
    WHERE c.id=${consentId} AND c.consent_hash=${consentHash} AND c.subject_user_id=${subjectId}
      AND c.respondent_type=${role} AND (c.respondent_user_id=c.subject_user_id)=${self}
      AND (audit.payload->>'relationshipId' IS NULL)=${self}
      AND c.prior_consent_id IS NULL AND c.purpose=${cognitiveAbilitySchoolConsentPurpose(scope.assignmentId)}
      AND c.visibility_scope=${cognitiveAbilitySchoolConsentScope} AND c.consent_version=${cognitiveAbilitySchoolConsentVersion}
      AND c.share_targets_json='[]'::jsonb
      AND c.accepted_at<=${now} AND c.revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM assessment_attempt_consents child WHERE child.prior_consent_id=c.id)
    FOR SHARE OF c,audit
  `
  if (!current) return noConsent()
  return current
}


export async function lockCognitiveAbilityConsentLineage(tx: Prisma.TransactionClient, ids: readonly string[]) {
  await tx.$queryRaw`SELECT id FROM assessment_attempt_consents
    WHERE id=ANY(${ids}::text[]) OR id IN (SELECT prior_consent_id FROM assessment_attempt_consents WHERE id=ANY(${ids}::text[]))
    ORDER BY id FOR SHARE`
}

/** Resolve the current permission across its acceptance, issuance and actual
 * parent relationship. At continuation the originally frozen relationship ID
 * must still hold. An unrelated active relationship cannot replace it.
 */
export async function readCognitiveAbilityGuardianConsent(
  tx: Prisma.TransactionClient,
  input: { consentId: string; consentHash: string; relationshipId?: string; subjectId: string; self: SelfConsent; now: Date },
): Promise<CognitiveAbilityGuardianConsent> {
  const { consentId, consentHash, subjectId, self, now } = input
  const guardian = await tx.assessmentAttemptConsent.findUnique({ where: { id: consentId },
    include: { priorConsent: { select: { revokedAt: true } }, supersedingConsent: { select: { id: true } } },
  })
  if (!guardian || guardian.respondentType !== 'PARENT' || !guardian.respondentUserId
    || guardian.subjectUserId !== subjectId || guardian.respondentUserId === subjectId
    || guardian.purpose !== self.purpose || guardian.visibilityScope !== self.visibilityScope
    || guardian.consentVersion !== self.consentVersion || guardian.consentHash !== consentHash
    || !guardian.acceptedAt || guardian.acceptedAt > now || guardian.revokedAt || guardian.priorConsent?.revokedAt || guardian.supersedingConsent) return noConsent()

  const relationshipId = input.relationshipId ?? null
  const [current] = await tx.$queryRaw<Array<{ id: string }>>`SELECT p.id FROM parent_student_relationships p
    JOIN users guardian ON guardian.id=p.parent_user_id
    WHERE p.parent_user_id=${guardian.respondentUserId} AND p.student_user_id=${subjectId}
    AND (${relationshipId}::text IS NULL OR p.id=${relationshipId})
    AND p.status='ACTIVE' AND p.approved_at<=${now} AND p.revoked_at IS NULL
    AND guardian.role='PARENT' AND guardian.account_domain='SCHOOL' AND guardian.is_active AND NOT guardian.is_frozen
    AND NOT guardian.must_change_password
    AND (guardian.expires_at IS NULL OR guardian.expires_at>${now}) ORDER BY p.id LIMIT 1 FOR SHARE OF p,guardian`
  if (!current) return noConsent()
  return { consentId, consentHash, relationshipId: current.id }
}

/** Called in the same transaction that authorizes and advances an education
 * checkpoint or commits FINAL. The existing relational guard already checks
 * the participant consent; this extends it to the separate minor permission.
 */
export async function assertCognitiveAbilityEducationGuardianCurrent(
  tx: Prisma.TransactionClient,
  input: { plan: CompositePublicationPlanV1; subjectId: string | null; consentId: string | null; now?: Date; schoolScope?: CognitiveAbilitySchoolScope },
): Promise<void> {
  const school = input.plan.slots.flatMap(slot => {
    const binding = slot.unitType === 'COGNITIVE' ? slot.sessionSnapshot.cognitiveAbilityBinding : undefined
    return binding?.entryType === 'SCHOOL' ? [binding] : []
  })
  const participation = school.find(binding => binding.schoolParticipation)?.schoolParticipation
  const minorBindings = school.filter(binding => ['A0', 'A1', 'A2', 'A3', 'A4'].includes(binding.ageBand))
  const guardianProof = minorBindings[0]?.guardianConsent
  const now = input.now ?? new Date()

  if (participation) {
    const { subjectId, schoolScope: scope } = input
    if (!subjectId || !scope || school.some(binding => !binding.schoolParticipation
      || canonicalHash(binding.schoolParticipation) !== canonicalHash(participation)
      || (binding.assessorMode === 'EXAMINER') !== Boolean(participation.examinerGrantHash)
      || binding.consentVersion !== cognitiveAbilitySchoolConsentVersion)
      || (minorBindings.length !== 0 && (minorBindings.length !== school.length || !guardianProof
        || minorBindings.some(binding => !binding.guardianConsent || canonicalHash(binding.guardianConsent) !== canonicalHash(guardianProof)))))
      return noConsent()
    await lockCognitiveAbilityConsentLineage(tx, [participation.consentId, ...(guardianProof ? [guardianProof.consentId] : [])])
    const self = await readCognitiveAbilitySchoolParticipationProof(tx, { ...participation, subjectId, scope, now, role: 'SELF' })
    if (guardianProof) {
      const parental = await readCognitiveAbilitySchoolParticipationProof(tx, { ...guardianProof, subjectId, scope, now, role: 'PARENT' })
      if (parental.relationshipId !== guardianProof.relationshipId) return noConsent()
      await readCognitiveAbilityGuardianConsent(tx, { ...guardianProof, subjectId, self, now })
    }
    if (participation.examinerGrantHash) {
      const { organizationId, assignmentId, respondentId: examinerId } = scope
      if (await readCognitiveAbilitySchoolExaminerGrant(tx, { organizationId, assignmentId, subjectId, examinerId })
        !== participation.examinerGrantHash) return noConsent()
    } else if (scope.respondentId !== subjectId) return noConsent()
    return
  }
  if (school.some(binding => binding.assessorMode === 'EXAMINER')) return noConsent()
  if (!minorBindings.length) return
  const guardian = minorBindings[0].guardianConsent
  if (!guardian || !input.subjectId || !input.consentId || minorBindings.some(({ guardianConsent }) =>
    guardianConsent?.consentId !== guardian.consentId || guardianConsent.consentHash !== guardian.consentHash
    || guardianConsent.relationshipId !== guardian.relationshipId)) return noConsent()

  await lockCognitiveAbilityConsentLineage(tx, [input.consentId, guardian.consentId])
  const self = await tx.assessmentAttemptConsent.findUnique({ where: { id: input.consentId },
    include: { priorConsent: { select: { revokedAt: true } }, supersedingConsent: { select: { id: true } } },
  })
  if (!self || self.subjectUserId !== input.subjectId || self.respondentUserId !== input.subjectId || self.respondentType !== 'SELF'
    || self.consentVersion !== minorBindings[0].consentVersion
    || !self.acceptedAt || self.acceptedAt > now || self.revokedAt || self.priorConsent?.revokedAt || self.supersedingConsent) return noConsent()
  await readCognitiveAbilityGuardianConsent(tx, { ...guardian, subjectId: input.subjectId, self, now })
}
