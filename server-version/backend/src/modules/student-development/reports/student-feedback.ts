import { prisma } from '../../../config/database'
import type { AuthenticatedPrincipal } from '../../../types'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { studentDevelopmentRehearsalAvailable } from '../support/admission.service'
import { readSchoolDevelopmentReport } from './service'

export async function tryReadStudentDevelopmentFeedback(actor: AuthenticatedPrincipal, executionId: string) {
  if (!studentDevelopmentRehearsalAvailable()) return null
  const [source] = await prisma.$queryRaw<{ organizationId: string; publicationHash: string }[]>`
    SELECT e.organization_id AS "organizationId", p.publication_hash AS "publicationHash"
    FROM assessment_run_executions e JOIN composite_assessment_attempts p
      ON e.runtime_binding_kind = 'COMPOSITE' AND e.runtime_binding_ref = p.id
    WHERE e.id = ${executionId} AND p.user_id = ${actor.userId}
      AND p.subject_user_id = ${actor.userId} AND p.publication_hash IS NOT NULL
  `
  if (!source) return null
  const publication = await loadCompositePublicationPlan(source.publicationHash)
  if (!publication.studentDevelopmentReport) return null
  const report = await prisma.$transaction(tx => readSchoolDevelopmentReport(tx, actor, {
    organizationId: source.organizationId, executionId,
  }), { timeout: 20_000 })
  return { schemaVersion: 1 as const, mode: 'STUDENT_DEVELOPMENT' as const, state: 'READY' as const,
    organizationId: source.organizationId, executionId, report }
}
