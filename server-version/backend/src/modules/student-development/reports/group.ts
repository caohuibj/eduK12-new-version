import { randomUUID } from 'node:crypto'
import { prisma } from '../../../config/database'
import type { AuthenticatedPrincipal } from '../../../types'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { assertCampusNoGroupDifferencing, assertCampusWholeRunSource, requireCampusGroupManager } from '../../campus/group-reports'
import { withCampusReportReleaseLock } from '../../campus/report-release-lock'
import { freezeRunTrackCohort, readReportingCohort } from '../../reporting/cohort'
import { assertSupportRehearsal } from '../support/admission.service'
import { assureDevelopmentReportConsents, identifyDevelopmentExecution, reportUnavailable } from './authority'
import { developmentGroupMinimum, developmentReportDomain, projectDevelopmentDistribution } from './projection'
import { developmentReportSelection } from './history'
import { StudentDevelopmentError } from '../plans'
import { developmentReportFromFinal, readDevelopmentFinal } from './source'

const releasedAction = 'STUDENT_DEVELOPMENT_GROUP_RELEASED'
const healthEnvironment = new Set(['adult_support', 'peer_support', 'load', 'rest'])
const withheld = () => ({ state: 'SUPPRESSED' as const, minimum: developmentGroupMinimum, metrics: [] })

export async function listDevelopmentGroups(actor: AuthenticatedPrincipal, organizationId: string) {
  assertSupportRehearsal()
  await requireCampusGroupManager(actor, organizationId)
  const candidates = await prisma.$queryRaw<Array<{ runId: string; trackId: string; publicationHash: string }>>`
    SELECT e.run_id AS "runId", e.track_id AS "trackId", p.publication_hash AS "publicationHash"
    FROM assessment_run_executions e
    JOIN assessment_runs r ON r.id = e.run_id AND r.organization_id = e.organization_id AND r.status = 'CLOSED'
    JOIN campus_activity_runs ar ON ar.run_id = r.id AND ar.organization_id = r.organization_id
    JOIN campus_activities a ON a.course_id = ar.course_id AND a.organization_id = r.organization_id AND a.status = 'CLOSED'
    JOIN composite_assessment_attempts p ON p.id = e.runtime_binding_ref AND e.runtime_binding_kind = 'COMPOSITE' AND p.status = 'COMPLETED'
    WHERE e.organization_id = ${organizationId} AND e.status = 'COMPLETED' AND p.publication_hash IS NOT NULL
    GROUP BY e.run_id, e.track_id, p.publication_hash ORDER BY MAX(r.closed_at) DESC LIMIT 30
  `
  const options = new Map<string, { runId: string; trackId: string; title: string; band: string; subject: string }>()
  for (const candidate of candidates) {
    const publication = await loadCompositePublicationPlan(candidate.publicationHash)
    const scope = publication.studentDevelopment
    if (!scope || !['H_A', 'M_A', 'M_B'].includes(scope.planKey) || scope.role !== 'student') continue
    try { developmentReportSelection(publication) }
    catch (cause) {
      if (cause instanceof StudentDevelopmentError) continue
      throw cause
    }
    options.set(candidate.trackId, { runId: candidate.runId, trackId: candidate.trackId,
      title: publication.title, band: scope.band, subject: scope.subject })
  }
  return { list: [...options.values()] }
}

export async function readDevelopmentGroup(actor: AuthenticatedPrincipal, input: { organizationId: string; runId: string; trackId: string }) {
  assertSupportRehearsal()
  await requireCampusGroupManager(actor, input.organizationId)
  return withCampusReportReleaseLock(input.organizationId, async () => {
    const n = await assertCampusWholeRunSource(input)
    if (n < developmentGroupMinimum) return withheld()
    await assertCampusNoGroupDifferencing(input)
    const cohort = await freezeRunTrackCohort({ ...input, generatedByUserId: actor.userId })
    if (cohort.eligibleN !== n || new Set(cohort.members.map(member => member.userId)).size !== n) return withheld()
    const group = await prisma.$transaction(async tx => {
      const sources = []
      for (const member of cohort.members) {
        const source = await identifyDevelopmentExecution(tx, { organizationId: input.organizationId,
          executionId: member.executionId, subjectUserId: member.userId })
        if (source.runId !== input.runId || source.trackId !== input.trackId || source.scope.role !== 'student') return reportUnavailable()
        if (source.scope.planKey !== 'H_A' && !['M_A', 'M_B'].includes(source.scope.planKey)) return reportUnavailable()
        await assureDevelopmentReportConsents(tx, source)
        const final = await readDevelopmentFinal(tx, source)
        sources.push({ view: await developmentReportFromFinal(tx, final), hash: final.meta.factsHash })
      }
      const first = sources[0]?.view
      if (!first || sources.some(source => canonicalHash(source.view.scope) !== canonicalHash(first.scope)
        || source.view.report.identity.digest !== first.report.identity.digest)) return reportUnavailable()
      return { first, sources }
    }, { timeout: 30_000 })
    const { first, sources } = group
    const targetId = canonicalHash([input.organizationId, input.runId, input.trackId, first.report.identity.digest])
    const existing = await prisma.organizationGovernanceAudit.findFirst({
      where: { organizationId: input.organizationId, targetType: 'StudentDevelopmentGroup', targetId, action: releasedAction },
      select: { payload: true },
    })
    if (existing?.payload) {
      const payload = existing.payload as { cohortSnapshotId?: string; factsDigest?: string }
      if (!payload.cohortSnapshotId) return reportUnavailable()
      const stored = await readReportingCohort(payload.cohortSnapshotId)
      if (stored.cohortIdentityHash !== cohort.cohortIdentityHash) return withheld()
    }

    const factsDigest = canonicalHash(sources.map(source => source.hash))
    if (existing && (existing.payload as { factsDigest?: string }).factsDigest !== factsDigest) return withheld()

    const health = developmentReportDomain(first.scope) === 'H'
    const metrics = first.units.flatMap(unit => unit.metrics.flatMap(metric => {
      if (metric.unit !== '1-5' || (health && !healthEnvironment.has(metric.metricId))) return []
      const values = sources.map(source => source.view.units.find(row => row.slot === unit.slot)
        ?.metrics.find(row => row.metricId === metric.metricId)?.value ?? null)
      return [{ tool: unit.tool, metricId: metric.metricId, label: metric.label, ...projectDevelopmentDistribution(values) }]
    }))
    if (!metrics.some(metric => metric.status === 'AVAILABLE')) return withheld()
    await requireCampusGroupManager(actor, input.organizationId)
    await assertCampusNoGroupDifferencing(input)
    if (!existing) {
      const id = randomUUID()
      await prisma.organizationGovernanceAudit.create({ data: { id, actorUserId: actor.userId, organizationId: input.organizationId,
        action: releasedAction, targetType: 'StudentDevelopmentGroup', targetId, domainEventId: id,
        payload: { cohortSnapshotId: cohort.id, factsDigest },
      } })
    }
    return { state: 'AVAILABLE' as const, minimum: developmentGroupMinimum, title: first.title,
      band: first.scope.band, subject: first.scope.subject, metrics,
      advice: health ? first.report.text.groupSupport : '优先了解时间负担，而不是归因于懒惰。' }
  })
}
