import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import type { AuthenticatedPrincipal } from '../../types'
import { saveCompositePublicationPlan } from '../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../assessment-runtime/public-templates'
import { addAssessmentRunTrackDraft } from '../assessment-run/repository'
import { lockAndAssertCampusActivityEditor } from '../campus/activity.service'
import { resolveEducationProductMemberScope } from '../organization/educationProductAccess'
import { selectRehearsalForm } from './rehearsal-form'
import { compileRehearsalPublication } from './rehearsal-materials'
import { rehearsalPrefix, rehearsalRequestFingerprint, rehearsalRolePolicy } from './rehearsal-resource'
import { listStudentDevelopmentPlans, studentDevelopmentSelection, StudentDevelopmentError } from './plans'
import { assertSupportRehearsal } from './support/admission.service'

export const rehearsalInput = z.object({ requestId: z.string().uuid(), expectedVersion: z.number().int().positive(),
  selection: studentDevelopmentSelection, subjectMembershipId: z.string().uuid(), respondentMembershipId: z.string().uuid().optional() }).strict()
type Scope = { organizationId: string; courseId: string; runId: string; actor: AuthenticatedPrincipal }
type Tx = Prisma.TransactionClient
async function assertEditor(tx: Tx, scope: Scope) {
  assertSupportRehearsal()
  const { activity } = await lockAndAssertCampusActivityEditor(tx, scope)
  if (activity.status !== 'DRAFT') throw new StudentDevelopmentError('PILOT_ONLY')
  const run = await tx.$queryRaw<{version: number}[]>`SELECT r.version FROM assessment_runs r JOIN campus_activity_runs ar
    ON ar.organization_id=r.organization_id AND ar.run_id=r.id WHERE ar.course_id=${scope.courseId}
    AND ar.organization_id=${scope.organizationId} AND r.id=${scope.runId} AND r.status='DRAFT' FOR UPDATE OF r`
  if (!run.length) throw new StudentDevelopmentError('REPORT_RESTRICTED')
  return run[0]
}
export async function listRehearsalPlans(tx: Tx, scope: Scope) {
  await assertEditor(tx, scope)
  return { plans: listStudentDevelopmentPlans() }
}
export async function prepareRehearsalTrack(tx: Tx, scope: Scope, input: z.infer<typeof rehearsalInput>) {
  const run = await assertEditor(tx, scope)
  const { selection, requestId, subjectMembershipId, respondentMembershipId } = input
  const self = selection.role === 'student', parent = selection.role === 'parent'
  if (self || parent ? respondentMembershipId !== undefined : !respondentMembershipId || respondentMembershipId === subjectMembershipId)
    throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const subject = { kind: 'MEMBERSHIP_IDS', membershipIds: [subjectMembershipId] }
  const respondent = self ? subject : parent ? { kind: 'RELATED_PARENT' } : { kind: 'MEMBERSHIP_IDS', membershipIds: [respondentMembershipId] }
  const resourceKey = rehearsalPrefix + scope.runId + ':' + requestId
  const code = rehearsalRequestFingerprint(resourceKey, selection, subject, respondent)
  const existing = await tx.compositeAssessment.findUnique({ where: { creationKey: resourceKey },
    select: { id: true, code: true, creationHash: true } })
  if (existing) {
    if (existing.code !== code) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    const [track] = await tx.$queryRaw<{id: string}[]>`SELECT id FROM assessment_run_tracks WHERE organization_id=${scope.organizationId}
      AND run_id=${scope.runId} AND resource_family='BUNDLE' AND resource_key=${resourceKey} AND resource_version=${selection.version}`
    if (!track) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
    return { state: 'DRAFT_PILOT', trackId: track.id, compositeId: existing.id, publicationHash: existing.creationHash! }
  }
  if (run.version !== input.expectedVersion) throw new StudentDevelopmentError('REFERENCE_MISMATCH')
  const [participant] = await tx.$queryRaw<{membershipId: string}[]>`
    SELECT membership_id AS "membershipId" FROM campus_activity_participants WHERE course_id=${scope.courseId}
      AND organization_id=${scope.organizationId} AND membership_id=${subjectMembershipId} AND status='ACTIVE' AND revoked_at IS NULL
    FOR SHARE`
  if (!participant) throw new StudentDevelopmentError('REPORT_RESTRICTED')
  const memberships = [subjectMembershipId, ...(respondentMembershipId ? [respondentMembershipId] : [])]
  const now = new Date()
  const active = await tx.organizationMembership.findMany({ where: { id: { in: memberships }, organizationId: scope.organizationId,
    validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] }, select: { id: true, userId: true } })
  if (active.length !== memberships.length) throw new StudentDevelopmentError('REPORT_RESTRICTED')
  if (selection.role === 'psychologist_or_authorized_reviewer' && !await resolveEducationProductMemberScope({
    actorUserId: active.find(row => row.id === respondentMembershipId)!.userId, organizationId: scope.organizationId,
    product: 'HUISCHOOL', requiredCapability: 'PSYCHOLOGY_STAFF' }, tx)) throw new StudentDevelopmentError('REPORT_RESTRICTED')
  const compositeId = randomUUID()
  const form = await selectRehearsalForm(tx, { ...scope, subjectMembershipId, requestId, selection })
  const plan = await compileRehearsalPublication(selection, compositeId, form)
  await saveCompositePublicationPlan(plan, publicTemplatesForDatabase(tx))
  await tx.compositeAssessment.create({ data: { id: compositeId, code, name: plan.title, courseId: scope.courseId,
    createdBy: scope.actor.userId, status: 'DRAFT', creationKey: resourceKey, creationHash: plan.publicationHash } })
  const track = await addAssessmentRunTrackDraft({ tx, organizationId: scope.organizationId, runId: scope.runId,
    actorUserId: scope.actor.userId, expectedVersion: input.expectedVersion, resource: { family: 'BUNDLE', key: resourceKey, version: selection.version },
    subjectSelector: subject, respondentSelector: respondent, requestedPolicy: rehearsalRolePolicy(selection.role) })
  return { state: 'DRAFT_PILOT', trackId: track.id, compositeId, publicationHash: plan.publicationHash }
}
