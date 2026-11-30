import type { Prisma } from '@prisma/client'
import { canonicalHash } from '../assessment-runtime/canonical'
import { StudentDevelopmentProtocolError } from './private-bank'

export type SchoolCaseContext = {
  attemptId: string
  executionId: string
  assignmentId: string
  actorId: string
  organizationId: string
}
function mismatch(): never { throw new StudentDevelopmentProtocolError('REFERENCE_MISMATCH') }
type ScopeRow = {
  id: string
  organizationId: string
  runId: string
  subjectActorId: string
}
type PriorRow = {
  id: string
  publicationHash: string
  seedEnvelope: string
  epoch: number
  bundleId: string
}

/**
 * Each School Run track owns its own episode. Frozen School, run and actor
 * establish a shared case while the episode and relational assignment must
 * match independently on every visit.
 */
export async function resolveSchoolSelfCase(tx: Prisma.TransactionClient, input: SchoolCaseContext) {
  const { attemptId, executionId, assignmentId, actorId, organizationId } = input
  const [caseRow] = await tx.$queryRaw<ScopeRow[]>`
    SELECT e.id, e.organization_id AS "organizationId", e.run_id AS "runId",
      e.subject_actor_snapshot_id AS "subjectActorId"
    FROM assessment_run_executions e
    JOIN composite_assessment_attempts p ON p.id = e.runtime_binding_ref
    JOIN assessment_run_actor_snapshots actor ON actor.id = e.subject_actor_snapshot_id
      AND actor.organization_id = e.organization_id AND actor.run_id = e.run_id
    JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id
      AND a.episode_id = p.episode_id AND a.subject_user_id = ${actorId} AND a.respondent_user_id = ${actorId}
    WHERE e.id = ${executionId} AND a.id = ${assignmentId} AND e.organization_id = ${organizationId}
      AND e.status = 'STARTED' AND e.runtime_binding_kind = 'COMPOSITE' AND p.id = ${attemptId}
      AND p.assignment_ref = a.id AND p.user_id = ${actorId} AND p.subject_user_id = ${actorId}
      AND e.subject_actor_snapshot_id = e.respondent_actor_snapshot_id AND actor.user_id = ${actorId}
  `
  if (!caseRow) return mismatch()
  return { ...caseRow, hash: canonicalHash([caseRow.organizationId, caseRow.runId, caseRow.subjectActorId]) }
}
export type SchoolSelfCase = Awaited<ReturnType<typeof resolveSchoolSelfCase>>

export async function readEarlierSchoolVisits(tx: Prisma.TransactionClient, input: SchoolCaseContext, caseRow: SchoolSelfCase) {
  const { attemptId, actorId, organizationId } = input
  const previous = await tx.$queryRaw<PriorRow[]>`
    SELECT p.id, p.publication_hash AS "publicationHash", p.unit_seeds_encrypted AS "seedEnvelope",
      p.attempt_epoch AS epoch, p.composite_assessment_id AS "bundleId"
    FROM assessment_run_executions e
    JOIN composite_assessment_attempts p ON p.id = e.runtime_binding_ref
    JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id
      AND a.episode_id = p.episode_id AND a.subject_user_id = ${actorId} AND a.respondent_user_id = ${actorId}
    WHERE e.organization_id = ${organizationId} AND e.run_id = ${caseRow.runId}
      AND e.subject_actor_snapshot_id = ${caseRow.subjectActorId} AND e.respondent_actor_snapshot_id = ${caseRow.subjectActorId}
      AND e.runtime_binding_kind = 'COMPOSITE' AND e.id <> ${caseRow.id} AND p.assignment_ref = a.id
      AND p.user_id = ${actorId} AND p.subject_user_id = ${actorId}
      AND p.publication_hash IS NOT NULL AND p.unit_seeds_encrypted IS NOT NULL
      AND p.started_at <= (SELECT started_at FROM composite_assessment_attempts WHERE id = ${attemptId})
    LIMIT 201
  `
  if (previous.length > 200) return mismatch()
  return previous
}

/** An imputed/suggested proctor is never sufficient. The active exact bundle
 * execution must identify this authenticated teacher as the frozen respondent. */
export async function assertSchoolWorkProctor(tx: Prisma.TransactionClient, input: SchoolCaseContext, subjectId: string) {
  const { attemptId, executionId, assignmentId, organizationId, actorId } = input
  const [scope] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT true AS allowed
    FROM assessment_run_executions e
    JOIN composite_assessment_attempts p ON p.id = e.runtime_binding_ref
    JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id
      AND a.episode_id = p.episode_id
    JOIN assessment_run_actor_snapshots actor ON actor.id = e.respondent_actor_snapshot_id
      AND actor.organization_id = e.organization_id AND actor.run_id = e.run_id
    JOIN assessment_run_actor_snapshots student ON student.id = e.subject_actor_snapshot_id
      AND student.organization_id = e.organization_id AND student.run_id = e.run_id
    WHERE e.id = ${executionId} AND a.id = ${assignmentId} AND p.id = ${attemptId}
      AND e.organization_id = ${organizationId} AND e.runtime_binding_kind = 'COMPOSITE' AND e.status = 'STARTED'
      AND p.assignment_ref = a.id AND a.status = 'STARTED' AND a.revoked_at IS NULL
      AND p.user_id = ${actorId} AND p.respondent_user_id = ${actorId} AND p.subject_user_id = ${subjectId}
      AND a.respondent_user_id = ${actorId} AND a.respondent_role = 'TEACHER'
      AND a.subject_user_id = ${subjectId} AND a.subject_role = 'STUDENT'
      AND actor.user_id = ${actorId} AND actor.actor_role = 'TEACHER'
      AND student.user_id = ${subjectId} AND student.actor_role = 'STUDENT'
  `
  if (!scope?.allowed) return mismatch()
}
