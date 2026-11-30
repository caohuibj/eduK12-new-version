import type { Prisma } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { canonicalHash } from '../assessment-runtime/canonical'
import { loadCompositePublicationPlan } from '../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../assessment-runtime/public-templates'
import type { RunResourcePolicy } from '../assessment-run/resourceAuthority'
import type { RunAttemptIdentityBinding } from '../assessment-run/startAdmission'
import { studentDevelopmentSelection, StudentDevelopmentError, type StudentDevelopmentSelection } from './plans'
import { assertSupportOfficer, assertSupportRehearsal } from './support/admission.service'

import { rehearsalPrefix } from './rehearsal-scope'
export { rehearsalPrefix } from './rehearsal-scope'
type Tx = Prisma.TransactionClient
type Ref = { family: string; key: string; version: string }
const mismatch = (): never => { throw new StudentDevelopmentError('REFERENCE_MISMATCH') }

export function rehearsalRolePolicy(role: StudentDevelopmentSelection['role']) {
  const self = role === 'student', parent = role === 'parent', professional = role === 'psychologist_or_authorized_reviewer'
  return { subjectRoles: [professional ? 'CLIENT' : 'STUDENT'],
    respondentRoles: [self ? 'STUDENT' : parent ? 'PARENT' : professional ? 'COUNSELOR' : 'TEACHER'],
    relationshipKinds: [self ? 'SELF' : parent ? 'PARENT_CHILD' : professional ? 'COUNSELOR_CLIENT' : 'CLASS_TEACHER_STUDENT'],
    perspectives: [self ? 'SELF_REPORT' : 'OBSERVER_REPORT'], analysisMode: 'INDIVIDUAL_ONLY', visibilityPolicyKey: self || professional ? 'STUDENT_DEVELOPMENT_PRIVATE_V1' : 'observer_private_respondent_v1',
    minimumRespondents: null }
}

export function rehearsalRequestFingerprint(resourceKey: string, selection: StudentDevelopmentSelection, subject: unknown, respondent: unknown) {
  return 'sdr-' + canonicalHash({ resourceKey, selection, subject, respondent })
}

/** The native resource key binds one School Run, its assigned participants and one frozen publication. */
export async function readRehearsalResource(tx: Tx, ref: Ref, scope?: { organizationId: string; runId: string }) {
  assertSupportRehearsal()
  const resourceKey = ref.key, parts = resourceKey.split(':')
  if (parts.length !== 3 || !resourceKey.startsWith(rehearsalPrefix) || ref.family !== 'BUNDLE') return mismatch()
  const runId = parts[1]
  if (scope && scope.runId !== runId) return mismatch()
  const rows = await tx.$queryRaw<{id: string; hash: string; code: string; organizationId: string; subject: unknown; respondent: unknown}[]>`
    SELECT c.id,c.creation_hash AS hash,c.code,activity.organization_id AS "organizationId",t.subject_selector AS subject,t.respondent_selector AS respondent
    FROM composite_assessments c
    JOIN campus_activity_runs activity ON activity.course_id=c.course_id AND activity.run_id=${runId}
    JOIN assessment_run_tracks t ON t.run_id=activity.run_id AND t.organization_id=activity.organization_id
      AND t.resource_family='BUNDLE' AND t.resource_key=c.creation_key AND t.resource_version=${ref.version}
    WHERE c.creation_key=${resourceKey} AND c.status='DRAFT' AND c.public_enabled=false AND c.copyable=false AND c.creation_hash IS NOT NULL
    LIMIT 2
  `
  const source = rows[0]
  if (rows.length !== 1 || (scope && source.organizationId !== scope.organizationId)) return mismatch()
  const plan = await loadCompositePublicationPlan(source.hash, publicTemplatesForDatabase(tx))
  if (plan.compositeId !== source.id || !plan.studentDevelopment || !plan.studentDevelopmentReport) return mismatch()
  const { declarationHash, ...rawSelection } = plan.studentDevelopment
  const selection = studentDevelopmentSelection.parse(rawSelection)
  if (selection.version !== ref.version || source.code !== rehearsalRequestFingerprint(resourceKey, selection, source.subject, source.respondent)) return mismatch()
  const mode = rehearsalRolePolicy(selection.role)
  const none = { mode: 'NONE' as const, metricKeys: [], longitudinalMetricKeys: [] }
  const policy: RunResourcePolicy = { ...mode, family: 'BUNDLE', key: resourceKey, version: ref.version, scientificMaturity: 'PILOT',
    applicabilityHash: canonicalHash({ selection, declarationHash, publicationHash: source.hash }),
    resultDisclosure: { schemaVersion: 1, policyKey: mode.visibilityPolicyKey, minimumRespondents: null,
      audiences: { RESPONDENT: none, SUBJECT: none, TEACHER: none, PARENT: none, PROFESSIONAL: none, ORGANIZATION: none, RESEARCH: none } },
    initiationModes: selection.role === 'student' ? ['ORG_ASSIGN', 'CLASS_ASSIGN']
      : selection.role === 'psychologist_or_authorized_reviewer' ? ['ORG_ASSIGN', 'PROFESSIONAL_ASSIGN'] : ['ORG_ASSIGN','RELATED_OBSERVER_ASSIGN'],
    runtimeLaunchTarget: { kind: 'COMPOSITE', ref: plan.compositeId } }
  return { policy, plan }
}

/** The native Run transaction has already admitted the current respondent, population and relational consent. */
export async function startRehearsalExecution(tx: Tx, input: {
  executionId: string; actorUserId: string; compositeId: string; ref: Ref; attemptIdentity: RunAttemptIdentityBinding
}) {
  assertSupportRehearsal()
  const [row] = await tx.$queryRaw<{organizationId: string; runId: string; policyHash: string; frozen: unknown}[]>`
    SELECT e.organization_id AS "organizationId",e.run_id AS "runId",t.resource_policy_hash AS "policyHash",t.frozen_resource_policy AS frozen
    FROM assessment_run_executions e JOIN assessment_run_tracks t ON t.id=e.track_id AND t.run_id=e.run_id AND t.organization_id=e.organization_id
    JOIN campus_activity_runs activity ON activity.run_id=e.run_id AND activity.organization_id=e.organization_id
    JOIN relational_assessment_assignments a ON a.id=e.relational_assignment_id AND a.id=${input.attemptIdentity.assignmentRef}
      AND a.resource_kind=t.resource_family AND a.resource_key=t.resource_key AND a.resource_version=t.resource_version
      AND a.policy_domain='ORGANIZATION_RUN' AND a.subject_user_id=${input.attemptIdentity.subjectUserId}
      AND a.respondent_user_id=${input.actorUserId} AND a.episode_id=${input.attemptIdentity.episodeId}
    WHERE e.id=${input.executionId} AND e.runtime_binding_ref IS NULL AND t.resource_family='BUNDLE' AND t.resource_key=${input.ref.key}
      AND t.resource_version=${input.ref.version}
  `
  if (!row) return mismatch()
  const { policy, plan } = await readRehearsalResource(tx, input.ref, row)
  if (plan.compositeId !== input.compositeId || canonicalHash(policy) !== row.policyHash || canonicalHash(row.frozen) !== row.policyHash) return mismatch()
  if (plan.studentDevelopment?.role === 'psychologist_or_authorized_reviewer') {
    await assertSupportOfficer(tx, row.organizationId, input.actorUserId)
  }
  const { startCompositeWholeV2Attempt } = await import('../composite/whole-v2.routes')
  const id = randomUUID()
  await startCompositeWholeV2Attempt(tx, { ...input.attemptIdentity, id, compositeAssessmentId: plan.compositeId, plan,
    userId: input.actorUserId, participantKey: 'user:' + input.actorUserId, attemptNo: 1 })
  return tx.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id } })
}
