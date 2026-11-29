import {schoolMaterials,schoolConfig,isSchoolTask} from '../../school-performance/config'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../../config/database'
import { createSqlRelationalAssignmentRepository } from '../../../assessment-relational/repository'
import { RelationalAssessmentError } from '../../../assessment-relational/errors'
import { configIds, configVersionFor, oralTaskKey } from './protocol'
import { oralConfigSchema } from './schema'

export const examinerAdministration = 'TEACHER_OBSERVED_STUDENT' as const
export { oralTaskKey } from './protocol'
export function reviewedOralIdentity(value: {
  testType: string
  engineVersion: string
  scoringVersion: string
  configVersion: string
  config: unknown
}) {
  if(isSchoolTask(value.testType))return value.engineVersion==='1.0.0'&&value.scoringVersion==='1.0.0'&&value.configVersion==='1.0.0'&&schoolConfig(value.testType).safeParse(value.config).success
  const parsed = oralConfigSchema.safeParse(value.config)
  if (!parsed.success || configVersionFor(parsed.data.gradeBand, parsed.data.form) !== value.configVersion)
    return false
  return (
    value.testType === oralTaskKey &&
    value.engineVersion === '1.0.0' &&
    value.scoringVersion === '1.0.0' &&
    configIds.includes(value.configVersion)
  )
}
/** Recheck the assigned adult at delivery and at FINAL, including consent withdrawal.
 * No actor or relationship can be asserted in a submitted trial. */
export async function isAssignedOralExaminer(
  sessionId: string,
  actor: string | null | undefined,
  scope?: { attemptId: string; itemId: string },
) {
  if (!actor) return false
  const [match] = await prisma.$queryRaw<
    Array<{ assignmentId: string; consentRoot: string | null; actualConsent: string | null }>
  >(Prisma.sql`
    SELECT r.id AS "assignmentId",r.consent_id AS "consentRoot",p.consent_id AS "actualConsent" FROM cognitive_sessions c JOIN composite_assessment_attempts p ON p.id=c.composite_attempt_id
    JOIN relational_assessment_assignments r ON r.id=p.assignment_ref AND r.episode_id=p.episode_id AND r.policy_domain='ORGANIZATION_RUN'
    JOIN assessment_run_executions e ON e.runtime_binding_kind='COMPOSITE' AND e.runtime_binding_ref=p.id AND e.relational_assignment_id=r.id
    JOIN assessment_run_actor_snapshots sub ON sub.id=e.subject_actor_snapshot_id AND sub.organization_id=e.organization_id
      AND sub.run_id=e.run_id AND sub.actor_role='STUDENT' AND sub.user_id=r.subject_user_id
    JOIN assessment_run_actor_snapshots resp ON resp.id=e.respondent_actor_snapshot_id AND resp.organization_id=e.organization_id
      AND resp.run_id=e.run_id AND resp.actor_role='TEACHER' AND resp.user_id=r.respondent_user_id
    JOIN composite_assessment_items slot ON slot.id=c.composite_item_id AND slot.composite_assessment_id=p.composite_assessment_id AND slot.type='COGNITIVE'
    JOIN users u ON u.id=r.respondent_user_id AND u.role='TEACHER' AND u.account_domain='SCHOOL'
    WHERE c.id=${sessionId} AND ((c.test_type=${oralTaskKey} AND c.config_version IN (${Prisma.join(configIds)}))
      OR (c.test_type IN (${Prisma.join(Object.keys(schoolMaterials))}) AND c.config_version='1.0.0'))
    AND c.engine_version='1.0.0' AND c.scoring_version='1.0.0'
    AND p.delivery_mode='FINAL_ONLY' AND c.delivery_mode='FINAL_ONLY'
    ${scope ? Prisma.sql`AND p.id=${scope.attemptId} AND slot.id=${scope.itemId}` : Prisma.empty}
    AND r.resource_key LIKE 'education-composition:SCHOOL:%:STUDENT:TEACHER_REPORT:1.0.0'
    AND c.user_id=${actor} AND p.user_id=c.user_id AND p.respondent_user_id=c.user_id AND r.respondent_user_id=c.user_id
    AND p.subject_user_id=r.subject_user_id AND r.subject_user_id<>r.respondent_user_id AND p.respondent_type='TEACHER'
    AND r.subject_role='STUDENT' AND r.respondent_role='TEACHER' AND r.perspective='OBSERVER_REPORT'
    AND r.relationship_kind IN ('CLASS_TEACHER_STUDENT','COURSE_TEACHER_STUDENT') AND r.revoked_at IS NULL
    AND r.status IN ('STARTED','COMPLETED')`)
  if (!match) return false
  if (!match.consentRoot) return match.actualConsent === null
  if (!match.actualConsent) return false
  // Issuance and acceptance can be separate rows. Check both through the existing consent contract.
  const repository = createSqlRelationalAssignmentRepository(prisma)
  const assignment = await repository.findById(match.assignmentId)
  if (!assignment || assignment.consentId !== match.consentRoot) return false
  try {
    return (await repository.resolveAcceptedConsent(assignment))?.consentId === match.actualConsent
  } catch (error) {
    if (error instanceof RelationalAssessmentError) return false
    throw error
  }
}
