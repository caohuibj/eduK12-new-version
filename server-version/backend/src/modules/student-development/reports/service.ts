import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import type { AuthenticatedPrincipal } from '../../../types'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { readCompositeFinalRaw } from '../../assessment-runtime/composite-final.reader'
import { ContentAuthorityError } from '../../measurement-content/content-authority'
import { assertContentAuthority } from '../../measurement-content/content-authority.repository'
import { resolveEducationProductMemberScope } from '../../organization/educationProductAccess'
import { parentPortalService } from '../../parent-portal/service'
import { readReportingArtifactRecord } from '../../reporting/artifact'
import { isActiveResearcher } from '../../survey/authority'
import { assertDevelopmentProfessionalDetail } from '../admission'
import { StudentDevelopmentError } from '../plans'
import { readStudentContactReceipt } from '../support/delivery.service'
import { assureDevelopmentReportConsents, developmentResearchDisclosureHash, identifyDevelopmentExecution,
  reportUnavailable, requireReportConsentPair } from './authority'
import { developmentReportDomain, projectDevelopmentReport, type DevelopmentReportOptions } from './projection'
import { readDevelopmentFinal } from './source'
import { reviewedDevelopmentReport } from './reviewed-work'

type Tx = Prisma.TransactionClient
type Source = Awaited<ReturnType<typeof identifyDevelopmentExecution>>
type Share = 'TEACHER' | 'RESEARCHER' | 'STUDENT'
type Scope = { executionId: string; organizationId: string }
type Grant = { audience: Share; viewerId: string; projectId?: string }

function isProctoredWork(scope: { role: string; planKey: string }) {
  return scope.role === 'school_proctor' && (scope.planKey === 'G_D_MATH' || scope.planKey === 'G_D_CREATIVE')
}

async function assureTeacherScope(tx: Tx, source: Source, actorId: string) {
  const member = await resolveEducationProductMemberScope({ actorUserId: actorId, organizationId: source.organizationId, product: 'HUISCHOOL' }, tx)
  if (!member) return reportUnavailable()
  const [scope] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT true AS allowed
    FROM organization_staff_class_assignments staff
    JOIN organization_student_class_assignments student ON student.organization_id = staff.organization_id
      AND student.class_unit_id = staff.class_unit_id AND student.valid_from <= statement_timestamp()
      AND (student.valid_until IS NULL OR student.valid_until > statement_timestamp())
    JOIN organization_memberships learner ON learner.id = student.membership_id AND learner.organization_id = student.organization_id
      AND learner.user_id = ${source.subjectUserId}
    JOIN organization_persona_grants persona ON persona.organization_id = staff.organization_id
      AND persona.membership_id = staff.membership_id AND persona.persona = 'TEACHER' AND persona.revoked_at IS NULL
    WHERE staff.organization_id = ${source.organizationId} AND staff.membership_id = ${member.membershipId}
      AND staff.staff_role IN ('TEACHING', 'HOMEROOM')
      AND staff.valid_from <= statement_timestamp()
      AND (staff.valid_until IS NULL OR staff.valid_until > statement_timestamp())
      AND NOT EXISTS (SELECT 1 FROM organization_access_denies d WHERE d.organization_id = staff.organization_id
        AND d.user_id = ${actorId} AND d.lifted_at IS NULL AND d.permission IN ('*','REPORT_READ','REPORT_MEMBER_READ'))
    LIMIT 1
  `
  if (!scope) return reportUnavailable()
}

function shareTarget(source: Source, grant: Grant) {
  return canonicalHash({ organization: source.organizationId, execution: source.executionId, epoch: source.attemptEpoch,
    publication: source.publicationHash, audience: grant.audience, viewer: grant.viewerId, project: grant.projectId ?? null })
}

const approvedAction = 'STUDENT_DEVELOPMENT_SHARE_APPROVED'
const revokedAction = 'STUDENT_DEVELOPMENT_SHARE_REVOKED'
const auditType = 'StudentDevelopmentReport'

async function disclosureAudit(tx: Tx, values: { actorId: string; organizationId: string; action: string; targetId: string },
  payload: Prisma.InputJsonObject,
) {
  const id = randomUUID()
  await tx.$executeRaw`
    INSERT INTO organization_governance_audits (id, domain_event_id, actor_user_id, organization_id,
      action, target_type, target_id, payload, created_at)
    VALUES (${id}, ${id}, ${values.actorId}, ${values.organizationId}, ${values.action},
      ${auditType}, ${values.targetId}, ${JSON.stringify(payload)}::jsonb, clock_timestamp())
  `
}

async function assureShared(tx: Tx, source: Source, grant: Grant) {
  const receipt = await tx.organizationGovernanceAudit.findFirst({
    where: { organizationId: source.organizationId, targetType: auditType, targetId: shareTarget(source, grant),
      action: { in: [approvedAction, revokedAction] } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { actorUserId: true, action: true, payload: true },
  })
  if (receipt?.action !== approvedAction || !receipt.payload || typeof receipt.payload !== 'object' || Array.isArray(receipt.payload)
    || typeof receipt.payload.contentGrantId !== 'string') return reportUnavailable()
  await assertContentAuthority(tx, {
    actorId: receipt.actorUserId, grantId: receipt.payload.contentGrantId, capability: 'report.publish',
    scope: { product: 'SCHOOL', scopeKind: 'ORGANIZATION', scopeId: source.organizationId,
      resourceKind: 'report', resourceKeys: [source.publicationHash] },
  })
  return receipt.payload
}

async function assureProfessional(tx: Tx, actor: AuthenticatedPrincipal, source: Source,
  support: Awaited<ReturnType<typeof assureDevelopmentReportConsents>>, mfaVerified: boolean,
) {
  if (actor.accountDomain !== 'SCHOOL' || actor.role !== 'TEACHER' || !mfaVerified) return reportUnavailable()
  if (support) {
    const authorizedCaseOwnerId = support.ownerId === actor.userId ? support.ownerId
      : support.backupDueAt && support.backupId === actor.userId ? support.backupId : null
    await assertDevelopmentProfessionalDetail(tx, { organizationId: source.organizationId, episodeId: source.episodeId,
      subjectId: source.subjectUserId, actorId: actor.userId, authorizedCaseOwnerId, mfaVerified })
    return
  }
  const member = await resolveEducationProductMemberScope({ actorUserId: actor.userId, organizationId: source.organizationId,
    product: 'HUISCHOOL', requiredCapability: 'PSYCHOLOGY_STAFF' }, tx)
  if (!member) return reportUnavailable()
  const [client] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT true AS allowed FROM organization_counselor_client_relationships client
    JOIN organization_memberships learner ON learner.id = client.client_membership_id
      AND learner.organization_id = client.organization_id AND learner.user_id = ${source.subjectUserId}
      AND learner.valid_from <= statement_timestamp() AND (learner.valid_until IS NULL OR learner.valid_until > statement_timestamp())
    JOIN organization_persona_grants persona ON persona.organization_id = learner.organization_id
      AND persona.membership_id = learner.id AND persona.persona = 'CLIENT' AND persona.revoked_at IS NULL
    WHERE client.organization_id = ${source.organizationId} AND client.counselor_membership_id = ${member.membershipId}
      AND client.valid_from <= statement_timestamp() AND (client.valid_until IS NULL OR client.valid_until > statement_timestamp())
    LIMIT 1
  `
  if (!client) return reportUnavailable()
}

function studentWorkDigest(report: Awaited<ReturnType<typeof reviewedDevelopmentReport>>) {
  if (!isProctoredWork(report.scope) || !report.units.length || report.units.some(unit =>
    !['G05', 'G07'].includes(unit.tool) || !['OK', 'PARTIAL'].includes(unit.quality)
    || !unit.metrics.some(metric => metric.value !== null))) return reportUnavailable()
  return canonicalHash(report.units)
}

export async function recordDevelopmentReportShare(tx: Tx, actor: AuthenticatedPrincipal, input: Scope & Grant & {
  contentGrantId: string; approvalRef: string; decision: 'APPROVE' | 'REVOKE'
}, mfaVerified: boolean) {
  const source = await identifyDevelopmentExecution(tx, input)
  const support = await assureDevelopmentReportConsents(tx, source)
  await assureProfessional(tx, actor, source, support, mfaVerified)
  if (input.audience === 'STUDENT' && (!isProctoredWork(source.scope) || input.viewerId !== source.subjectUserId || input.projectId)) return reportUnavailable()
  if (input.audience === 'RESEARCHER' && (!input.projectId || developmentReportDomain(source.scope) === 'H')) return reportUnavailable()
  await assertContentAuthority(tx, {
    actorId: actor.userId, grantId: input.contentGrantId, capability: 'report.publish',
    scope: { product: 'SCHOOL', scopeKind: 'ORGANIZATION', scopeId: source.organizationId, resourceKind: 'report',
      resourceKeys: [source.publicationHash] },
  })
  let workSummaryHash: string | undefined
  // Only live recipient authority can be approved. It is checked again on every read.
  if (input.decision === 'APPROVE') {
    if (input.audience === 'STUDENT') {
      const final = await readDevelopmentFinal(tx, source)
      workSummaryHash = studentWorkDigest(await reviewedDevelopmentReport(tx, final, 'STUDENT'))
    } else if (input.audience === 'TEACHER') await assureTeacherScope(tx, source, input.viewerId)
    else if (input.audience === 'RESEARCHER') {
      const project = await tx.surveyProject.findFirst({ where: { id: input.projectId, ownerUserId: input.viewerId, status: 'DRAFT' }, select: { id: true } })
      if (!project || !await isActiveResearcher(input.viewerId)) return reportUnavailable()
      await requireReportConsentPair(tx, source, developmentResearchDisclosureHash(project.id, source.publicationHash, source.report.identity.digest), project.id)
    }
  }
  const targetId = shareTarget(source, input)
  await tx.$queryRaw`SELECT id FROM composite_assessment_attempts WHERE id = ${source.attemptId} FOR UPDATE`
  const action = input.decision === 'APPROVE' ? approvedAction : revokedAction
  await disclosureAudit(tx, { actorId: actor.userId, organizationId: source.organizationId, action, targetId },
    { contentGrantId: input.contentGrantId, approvalRefHash: canonicalHash(input.approvalRef),
      ...(workSummaryHash ? { workSummaryHash } : {}), audience: input.audience, template: source.report.identity.digest })
  return { decision: input.decision }
}

async function parentProjection(actor: AuthenticatedPrincipal, source: Source, artifactId: string) {
  const verified = await parentPortalService.readReport(actor, source.subjectUserId, artifactId)
  const artifact = await readReportingArtifactRecord(artifactId)
  const bound = artifact.artifactPayload.source as { runId?: string; trackId?: string; subjectUserId?: string }
  const domain = developmentReportDomain(source.scope)
  if (domain === 'E' || artifact.organizationId !== source.organizationId || bound.runId !== source.runId || bound.trackId !== source.trackId
    || bound.subjectUserId !== source.subjectUserId || verified.mode !== 'EDUCATIONAL_SUMMARY') return reportUnavailable()
  const action = source.report.text.parentActions[domain]
  if (![verified.summary, ...verified.blocks.map(block => block.text)].includes(action)) return reportUnavailable()
  return { audience: 'PARENT' as const, action }
}

/** Linked School slots remain independent observations with their own exact versions and permissions. */
async function readOtherSchoolObservations(tx: Tx, actor: AuthenticatedPrincipal, source: Source,
  audience: DevelopmentReportOptions['audience'], mfaVerified: boolean,
) {
  const domain = developmentReportDomain(source.scope)
  if (!['G', 'M'].includes(domain) || !['STUDENT', 'PROFESSIONAL'].includes(audience)) return []
  const siblings = await tx.$queryRaw<{ executionId: string; publicationHash: string }[]>`
    SELECT e.id AS "executionId", p.publication_hash AS "publicationHash"
    FROM assessment_run_executions e
    JOIN assessment_run_executions anchor ON anchor.id = ${source.executionId}
      AND anchor.organization_id = e.organization_id AND anchor.run_id = e.run_id
      AND anchor.subject_actor_snapshot_id = e.subject_actor_snapshot_id
    JOIN composite_assessment_attempts p ON e.runtime_binding_kind = 'COMPOSITE' AND e.runtime_binding_ref = p.id
      AND p.publication_hash IS NOT NULL AND p.receipt_only = false
    WHERE e.id <> anchor.id AND e.status = 'COMPLETED'
      AND (${audience === 'PROFESSIONAL'}::boolean OR p.respondent_user_id = ${actor.userId}
        OR (${domain === 'G'}::boolean AND p.subject_user_id = ${actor.userId}))
    ORDER BY e.created_at, e.id LIMIT 25
  `
  if (siblings.length > 24) return []
  const units = []
  for (const sibling of siblings) {
    const publication = await loadCompositePublicationPlan(sibling.publicationHash, publicTemplatesForDatabase(tx))
    const selection = publication.studentDevelopment
    if (!selection || !selection.planKey.startsWith(domain + '_')
      || selection.band !== source.scope.band || selection.subject !== source.scope.subject) continue
    if (audience === 'STUDENT' && selection.role !== 'student' && !isProctoredWork(selection)) continue
    try {
      const observed = await identifyDevelopmentExecution(tx, {
        executionId: sibling.executionId, organizationId: source.organizationId, subjectUserId: source.subjectUserId,
      })
      await assureDevelopmentReportConsents(tx, observed)
      let workGrant: Awaited<ReturnType<typeof assureShared>> | undefined
      if (audience === 'STUDENT' && (observed.scope.role !== 'student' || observed.respondentUserId !== actor.userId)) {
        if (!isProctoredWork(observed.scope) || observed.subjectUserId !== actor.userId) continue
        workGrant = await assureShared(tx, observed, { audience, viewerId: actor.userId })
      }
      if (audience === 'PROFESSIONAL') await assureProfessional(tx, actor, observed, null, mfaVerified)
      const final = await readDevelopmentFinal(tx, observed)
      const row = await reviewedDevelopmentReport(tx, final, audience)
      if (workGrant && workGrant.workSummaryHash !== studentWorkDigest(row)) continue
      units.push(...row.units.map(unit => ({ ...unit, date: row.date, slot: final.meta.factsHash + ':' + unit.slot })))
    } catch (cause) {
      if (cause instanceof ContentAuthorityError && cause.code === 'CONTENT_AUTHORITY_DENIED') continue
      if (!(cause instanceof StudentDevelopmentError) || !['REPORT_RESTRICTED', 'CONSENT_MISSING'].includes(cause.code)) throw cause
    }
  }
  return units
}

export async function readSchoolDevelopmentReport(tx: Tx, actor: AuthenticatedPrincipal, input: Scope & {
  professional?: boolean; parentArtifactId?: string; format?: 'screen' | 'print';
}, mfaVerified = false) {
  if (actor.accountDomain !== 'SCHOOL' || !['STUDENT', 'PARENT', 'TEACHER'].includes(actor.role)) return reportUnavailable()
  const source = await identifyDevelopmentExecution(tx, { ...input, ...(actor.role === 'STUDENT' ? { subjectUserId: actor.userId } : {}) })
  const [deny] = await tx.$queryRaw<{ denied: boolean }[]>`
    SELECT true AS denied FROM organization_access_denies WHERE organization_id = ${source.organizationId}
      AND user_id = ${actor.userId} AND lifted_at IS NULL AND permission IN ('*','REPORT_READ','REPORT_MEMBER_READ')
  `
  if (deny) return reportUnavailable()
  const support = await assureDevelopmentReportConsents(tx, source)
  let workGrant: Awaited<ReturnType<typeof assureShared>> | undefined
  let options: DevelopmentReportOptions
  if (input.professional) {
    await assureProfessional(tx, actor, source, support, mfaVerified)
    options = { audience: 'PROFESSIONAL' }
  } else if (actor.role === 'STUDENT') {
    if (source.respondentUserId !== actor.userId || source.scope.role !== 'student') {
      if (!isProctoredWork(source.scope) || source.subjectUserId !== actor.userId) return reportUnavailable()
      workGrant = await assureShared(tx, source, { audience: 'STUDENT', viewerId: actor.userId })
    }
    options = { audience: 'STUDENT' }
    if (source.scope.planKey === 'H_A') options.contact = await readStudentContactReceipt(tx, actor.userId, source.attemptId)
  } else if (actor.role === 'PARENT') {
    if (!input.parentArtifactId) return reportUnavailable()
    options = { audience: 'PARENT', share: await parentProjection(actor, source, input.parentArtifactId) }
  } else {
    await assureTeacherScope(tx, source, actor.userId)
    await assureShared(tx, source, { audience: 'TEACHER', viewerId: actor.userId })
    options = { audience: 'TEACHER', share: { audience: 'TEACHER', action: source.report.text.teacherSupport } }
  }
  const final = await readDevelopmentFinal(tx, source)
  if (input.professional && support) {
    const raw = await readCompositeFinalRaw(tx, source)
    if (!raw || final.meta.payloadHash !== raw.meta.payloadHash) return reportUnavailable()
    options.professionalDetail = {
      delivery: support.status, owner: support.ownerId, backup: support.backupId,
      answers: Object.entries(raw.raw.units).flatMap(([slot, unit]) => unit.unitType === 'SCALE'
        ? [{ slot, fields: unit.codes.map((key, index) => ({ key, value: unit.values[index] })) }] : []),
    }
  }
  const sourceView = await reviewedDevelopmentReport(tx, final, options.audience)
  if (workGrant && workGrant.workSummaryHash !== studentWorkDigest(sourceView)) return reportUnavailable()
  const linked = workGrant ? [] : await readOtherSchoolObservations(tx, actor, source, options.audience, mfaVerified)
  const report = projectDevelopmentReport({ ...sourceView, units: [...sourceView.units, ...linked] }, options)
  if (!report) return reportUnavailable()
  if (input.professional || input.format === 'print') {
    await disclosureAudit(tx, { actorId: actor.userId, organizationId: source.organizationId,
      action: input.format === 'print' ? 'STUDENT_DEVELOPMENT_REPORT_PRINTED' : 'STUDENT_DEVELOPMENT_REPORT_READ',
      targetId: canonicalHash([source.executionId, source.publicationHash, source.attemptEpoch]) }, { audience: options.audience })
  }
  return report
}

export async function resolveDevelopmentResearchSource(tx: Tx, actorId: string, input: Scope & {
  projectId: string; grantId: string
}) {
  const source = await identifyDevelopmentExecution(tx, input)
  if (developmentReportDomain(source.scope) === 'H') return reportUnavailable()
  const project = await tx.surveyProject.findFirst({
    where: { id: input.projectId, ownerUserId: actorId, status: 'DRAFT' }, select: { id: true },
  })
  if (!project || !await isActiveResearcher(actorId)) return reportUnavailable()
  await assertContentAuthority(tx, {
    actorId, grantId: input.grantId, capability: 'data.reinterpret',
    scope: { product: 'SURVEY', scopeKind: 'PROJECT', scopeId: project.id, resourceKind: 'data', resourceKeys: [source.publicationHash] },
  })
  await assureShared(tx, source, { audience: 'RESEARCHER', viewerId: actorId, projectId: project.id })
  await assureDevelopmentReportConsents(tx, source)
  await requireReportConsentPair(tx, source, developmentResearchDisclosureHash(project.id, source.publicationHash, source.report.identity.digest), project.id)
  const report = projectDevelopmentReport(await reviewedDevelopmentReport(tx, await readDevelopmentFinal(tx, source), 'RESEARCHER'), { audience: 'RESEARCHER' })
  if (!report) return reportUnavailable()
  return { source, report }
}
