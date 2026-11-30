import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { seedStudentDevelopmentForm } from './compile'
import { developmentBand, selectStudentDevelopmentPlan, StudentDevelopmentError, type StudentDevelopmentSelection } from './plans'
import { readRehearsalResource, rehearsalPrefix, rehearsalRequestFingerprint } from './rehearsal-resource'

const assignedConfig = z.object({ band: developmentBand, form: z.enum(['A', 'B']) })
const mismatch = (): never => { throw new StudentDevelopmentError('REFERENCE_MISMATCH') }

/** Resolve the form while the School draft run is locked. Follow-up executions
 * independently validate the earlier attempt and any required time window. */
export async function selectRehearsalForm(tx: Prisma.TransactionClient, input: {
  organizationId: string; courseId: string; runId: string; subjectMembershipId: string; requestId: string
  selection: StudentDevelopmentSelection
}): Promise<'A' | 'B'> {
  const { selection, organizationId, runId, subjectMembershipId } = input
  const { plan } = selectStudentDevelopmentPlan(selection)
  const firstVisit = plan.planKey === 'G_B' ? 'G_A' : plan.linkedPlan
  if (!firstVisit) return seedStudentDevelopmentForm({ assignmentOpaqueId: input.requestId, planKey: plan.planKey,
    version: selection.version, counterbalanceSalt: organizationId }).form

  const subject = { kind: 'MEMBERSHIP_IDS', membershipIds: [subjectMembershipId] }
  const prior = { ...selection, planKey: firstVisit }
  const rows = await tx.$queryRaw<{ resourceKey: string; code: string }[]>`
    SELECT t.resource_key AS "resourceKey", c.code FROM assessment_run_tracks t
    JOIN composite_assessments c ON c.creation_key = t.resource_key AND c.course_id = ${input.courseId}
    WHERE t.organization_id = ${organizationId} AND t.run_id = ${runId}
      AND t.resource_family = 'BUNDLE' AND t.resource_version = ${selection.version}
      AND t.resource_key LIKE ${rehearsalPrefix + runId + ':%'}
      AND t.subject_selector = ${JSON.stringify(subject)}::jsonb AND t.respondent_selector = t.subject_selector
  `
  const matches = rows.filter(row => row.code === rehearsalRequestFingerprint(row.resourceKey, prior, subject, subject))
  if (matches.length !== 1) return mismatch()
  const ref = { family: 'BUNDLE', key: matches[0].resourceKey, version: selection.version }
  const { plan: publication } = await readRehearsalResource(tx, ref, { organizationId, runId })
  let form: 'A' | 'B' | undefined
  for (const slot of publication.slots) {
    if (slot.unitType !== 'COGNITIVE') continue
    const config = assignedConfig.safeParse(slot.sessionSnapshot.config)
    if (!config.success || config.data.band !== selection.band || (form && config.data.form !== form)) return mismatch()
    form = config.data.form
  }
  return form ?? mismatch()
}
