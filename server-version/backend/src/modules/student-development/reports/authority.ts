import { Prisma } from '@prisma/client'
import { currentRunPopulationAuthoritySql } from '../../assessment-run/currentPopulationAuthority'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { loadCompositePublicationPlan, type CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { assertDevelopmentConsents } from '../admission'
import { selectStudentDevelopmentPlan, StudentDevelopmentError, studentDevelopmentManifestHash, studentDevelopmentSelection } from '../plans'
import { assertCaseConsents, assertSupportRehearsal, readSupportCase } from '../support/admission.service'
import { developmentReportIdentity } from './report-content'

export const reportUnavailable = (): never => { throw new StudentDevelopmentError('REPORT_RESTRICTED') }

type Tx = Prisma.TransactionClient
export type DevelopmentExecutionSource = {
  executionId: string; organizationId: string; runId: string; trackId: string
  attemptId: string; attemptEpoch: number; publicationHash: string; episodeId: string
  subjectUserId: string; respondentUserId: string; purpose: ReturnType<typeof selectStudentDevelopmentPlan>['plan']['purpose']
}

export function developmentReportSelection(publication: CompositePublicationPlanV1) {
  const binding = publication.studentDevelopment
  if (!binding || binding.declarationHash !== studentDevelopmentManifestHash
    || canonicalHash(publication.studentDevelopmentReport ?? null) !== canonicalHash(developmentReportIdentity)) return reportUnavailable()
  const { declarationHash: _hash, ...selection } = binding
  const scope = studentDevelopmentSelection.parse(selection)
  const { plan, slots } = selectStudentDevelopmentPlan(scope)
  if (plan.maturity !== 'DRAFT_PILOT' || slots.length !== publication.slots.length) return reportUnavailable()
  return { scope, plan, slots }
}

/** Existing School Run, participant and consent authority must qualify in its current state. */
export async function identifyDevelopmentExecution(tx: Tx, input: {
  executionId: string; organizationId: string; subjectUserId?: string
}) {
  assertSupportRehearsal()
  const [row] = await tx.$queryRaw<Array<Omit<DevelopmentExecutionSource, 'purpose'>>>(Prisma.sql`
    SELECT e.id AS "executionId", e.organization_id AS "organizationId", e.run_id AS "runId", e.track_id AS "trackId",
      p.id AS "attemptId", p.attempt_epoch AS "attemptEpoch", p.publication_hash AS "publicationHash",
      p.episode_id AS "episodeId", a.subject_user_id AS "subjectUserId", a.respondent_user_id AS "respondentUserId"
    FROM assessment_run_executions e
    JOIN assessment_runs r ON r.id = e.run_id AND r.organization_id = e.organization_id
      AND r.status IN ('PUBLISHED', 'CLOSED')
    JOIN assessment_run_tracks track ON track.id = e.track_id AND track.run_id = e.run_id
      AND track.organization_id = e.organization_id AND track.resource_family = 'BUNDLE'
    JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id
      AND a.status = 'COMPLETED' AND a.revoked_at IS NULL AND a.resource_kind = 'BUNDLE'
      AND a.policy_domain = 'ORGANIZATION_RUN' AND a.resource_key = track.resource_key AND a.resource_version = track.resource_version
    JOIN composite_assessment_attempts p ON p.id = e.runtime_binding_ref AND e.runtime_binding_kind = 'COMPOSITE'
      AND p.assignment_ref = a.id AND p.episode_id = a.episode_id AND p.status = 'COMPLETED'
      AND p.subject_user_id = a.subject_user_id AND p.user_id = a.respondent_user_id
      AND p.respondent_user_id = a.respondent_user_id AND p.publication_hash IS NOT NULL AND p.receipt_only = false
    WHERE e.id = ${input.executionId} AND e.organization_id = ${input.organizationId} AND e.status = 'COMPLETED'
      ${input.subjectUserId ? Prisma.sql`AND a.subject_user_id = ${input.subjectUserId}` : Prisma.empty}
      AND EXISTS(SELECT 1 FROM campus_activity_runs activity
        WHERE activity.organization_id = e.organization_id AND activity.run_id = e.run_id)
      AND ${currentRunPopulationAuthoritySql(Prisma.sql`e.id`, 'REPORT_READ')}
  `)
  if (!row) return reportUnavailable()
  const publication = await loadCompositePublicationPlan(row.publicationHash, publicTemplatesForDatabase(tx))
  const { scope, plan } = developmentReportSelection(publication)
  return { ...row, purpose: plan.purpose, scope, publication }
}

type AuthorizedDevelopmentExecution = Awaited<ReturnType<typeof identifyDevelopmentExecution>>

export async function assureDevelopmentReportConsents(tx: Tx, source: AuthorizedDevelopmentExecution) {
  if (source.purpose === 'UNIVERSAL_MENTAL_HEALTH' || source.purpose === 'INDIVIDUAL_SUPPORT') {
    const support = await readSupportCase(tx, source.episodeId)
    if (source.publicationHash !== support.publicationHash || source.organizationId !== support.organizationId
      || source.subjectUserId !== support.subjectId) return reportUnavailable()
    await assertCaseConsents(tx, support, new Date())
    return support
  }
  await requireReportConsentPair(tx, source, developmentReportIdentity.digest)
  return null
}

export function developmentResearchDisclosureHash(projectId: string, publicationHash: string) {
  return canonicalHash({ projectId, publicationHash, template: developmentReportIdentity.digest, use: 'DEIDENTIFIED_STUDENT_DEVELOPMENT_RESEARCH' })
}

export async function requireReportConsentPair(tx: Tx, source: AuthorizedDevelopmentExecution, disclosureHash: string,
  researchProjectId?: string,
) {
  const use = researchProjectId ? 'research:' + researchProjectId : source.purpose
  const purpose = 'student-development:' + use + ':' + source.episodeId
  const visibilityScope = 'student-development:' + source.organizationId + ':' + disclosureHash
  const consents = await tx.assessmentAttemptConsent.findMany({
    where: { subjectUserId: source.subjectUserId, purpose, visibilityScope, consentVersion: developmentReportIdentity.version,
      revokedAt: null, acceptedAt: { lte: new Date() }, respondentType: { in: ['SELF', 'PARENT'] } },
    select: { id: true, respondentType: true }, take: 3,
  })
  const student = consents.find(consent => consent.respondentType === 'SELF')
  const guardian = consents.find(consent => consent.respondentType === 'PARENT')
  if (consents.length !== 2 || !student || !guardian) return reportUnavailable()
  await assertDevelopmentConsents(tx, {
    organizationId: source.organizationId, subjectId: source.subjectUserId, episodeId: source.episodeId,
    studentConsentId: student.id, guardianConsentId: guardian.id, purpose: source.purpose,
    disclosureHash, consentVersion: developmentReportIdentity.version, researchProjectId,
  })
}
