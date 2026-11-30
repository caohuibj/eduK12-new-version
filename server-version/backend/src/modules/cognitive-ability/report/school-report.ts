import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../config/database'
import type { AuthenticatedPrincipal } from '../../../types'
import { campusStudentReference } from '../../campus/studentReference'
import { currentRunPopulationAuthoritySql } from '../../assessment-run/currentPopulationAuthority'
import { validateResultDisclosureContract } from '../../assessment-policy/result-disclosure'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { loadCompositePublicationPlan, type CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { parentPortalService } from '../../parent-portal/service'
import { assertProtectedFeedbackManagerAccess, resolveProtectedFeedbackManagerContext } from '../../reporting/protectedFeedback'
import { ReportingError, reportingFail } from '../../reporting/types'
import { CognitiveAbilityAdmissionError } from '../contract/admission'
import { cognitiveAbilityProductIds } from '../contract/manifest'
import { ReasoningReviewError } from '../reasoning/review-source'
import { deriveReasoningReviewOutcome } from '../reasoning/review.service'
import { assertCognitiveAbilityEducationGuardianCurrent } from '../runtime/entry-admission-guardian'
import { readCognitiveAbilityNativeFinalReport } from './native-final'

type SchoolProfessionalInput = { organizationId: string; executionId: string }
type SchoolParentInput = { childId: string; artifactId: string }
type ProfessionalSource = {
  attemptId: string
  attemptEpoch: number
  publicationHash: string
  executionId: string
  assignmentId: string
  completedAt: Date
  mode: 'SELF' | 'EXAMINER'
  consentId: string | null
  consentVersion: string | null
  subjectUserId: string
  respondentUserId: string
  policy: Record<string, unknown>
  policyHash: string
}

function hidden(): never {
  return reportingFail('CAMPUS_REPORT_NOT_FOUND', 'campus report not found', 404)
}

function professionalSourceQuery(actorId: string, organizationId: string, counselorMembershipId: string, selection: Prisma.Sql) {
  return Prisma.sql`
    SELECT e.id AS "executionId", assignment.id AS "assignmentId", attempt.id AS "attemptId",
      attempt.attempt_epoch AS "attemptEpoch", attempt.publication_hash AS "publicationHash",
      subject.user_id AS "subjectUserId", respondent.user_id AS "respondentUserId", final.completed_at AS "completedAt",
      consent.id AS "consentId", consent.consent_version AS "consentVersion", track.frozen_resource_policy AS policy,
      track.resource_policy_hash AS "policyHash",
      CASE WHEN assignment.relationship_kind='SELF' THEN 'SELF' ELSE 'EXAMINER' END AS mode
    FROM assessment_run_executions e
    JOIN assessment_runs run ON run.id=e.run_id AND run.organization_id=e.organization_id
      AND run.status IN ('PUBLISHED','CLOSED')
    JOIN organizations org ON org.id=e.organization_id AND org.product_domain='SCHOOL' AND org.status='ACTIVE'
    JOIN assessment_run_tracks track ON track.id=e.track_id AND track.run_id=e.run_id AND track.organization_id=e.organization_id
    JOIN assessment_run_relationship_snapshots relation ON relation.id=e.relationship_snapshot_id
      AND relation.run_id=e.run_id AND relation.organization_id=e.organization_id
      AND relation.subject_actor_snapshot_id=e.subject_actor_snapshot_id
      AND relation.respondent_actor_snapshot_id=e.respondent_actor_snapshot_id
    JOIN assessment_run_actor_snapshots subject ON subject.id=e.subject_actor_snapshot_id AND subject.run_id=e.run_id
      AND subject.organization_id=e.organization_id AND subject.actor_role='STUDENT' AND subject.provenance_kind='ORG_MEMBER'
    JOIN assessment_run_actor_snapshots respondent ON respondent.id=e.respondent_actor_snapshot_id AND respondent.run_id=e.run_id
      AND respondent.organization_id=e.organization_id AND respondent.provenance_kind='ORG_MEMBER'
    JOIN composite_assessment_attempts attempt ON attempt.id=e.runtime_binding_ref AND attempt.status='COMPLETED'
      AND attempt.subject_user_id=subject.user_id AND attempt.respondent_user_id=respondent.user_id AND attempt.user_id=respondent.user_id
      AND attempt.delivery_mode='FINAL_ONLY' AND NOT attempt.receipt_only
    JOIN composite_attempt_finals final ON final.attempt_id=attempt.id AND final.attempt_epoch=attempt.attempt_epoch
      AND final.organization_id=e.organization_id AND final.publication_hash=attempt.publication_hash
    JOIN relational_assessment_assignments assignment ON assignment.id=e.relational_assignment_id AND assignment.id=attempt.assignment_ref
      AND assignment.subject_user_id=subject.user_id AND assignment.respondent_user_id=respondent.user_id
      AND assignment.subject_role=subject.actor_role AND assignment.respondent_role=respondent.actor_role
      AND assignment.relationship_kind=relation.relationship_kind AND assignment.policy_domain='ORGANIZATION_RUN'
      AND assignment.status='COMPLETED' AND assignment.revoked_at IS NULL
    LEFT JOIN assessment_attempt_consents root ON root.id=assignment.consent_id
    LEFT JOIN assessment_attempt_consents consent ON consent.id=attempt.consent_id
    WHERE e.organization_id=${organizationId} AND e.status='COMPLETED' AND e.runtime_binding_kind='COMPOSITE'
      AND ((assignment.relationship_kind='SELF' AND assignment.perspective='SELF_REPORT'
        AND respondent.actor_role='STUDENT' AND respondent.user_id=subject.user_id
        AND track.frozen_resource_policy#>>'{educationComposition,origin,variantKey}'='STUDENT:SELF')
        OR (assignment.relationship_kind IN ('CLASS_TEACHER_STUDENT','COURSE_TEACHER_STUDENT')
        AND assignment.perspective='OBSERVER_REPORT' AND respondent.actor_role='TEACHER' AND respondent.user_id<>subject.user_id
        AND track.frozen_resource_policy#>>'{educationComposition,origin,variantKey}'='STUDENT:TEACHER_REPORT'))
      AND ((assignment.relationship_kind='SELF' AND assignment.consent_id IS NULL AND attempt.consent_id IS NULL)
        OR (root.prior_consent_id IS NULL AND root.revoked_at IS NULL
          AND ((consent.id=root.id AND root.accepted_at IS NOT NULL)
            OR (consent.prior_consent_id=root.id AND root.accepted_at IS NULL))
          AND consent.subject_user_id=subject.user_id AND root.subject_user_id=subject.user_id
          AND consent.respondent_user_id=respondent.user_id AND root.respondent_user_id=respondent.user_id
          AND consent.respondent_type=root.respondent_type
          AND consent.respondent_type=CASE WHEN assignment.relationship_kind='SELF' THEN 'SELF' ELSE 'TEACHER' END
          AND consent.consent_version=root.consent_version AND consent.consent_hash=root.consent_hash
          AND consent.purpose=root.purpose AND consent.visibility_scope=root.visibility_scope
          AND consent.share_targets_json IS NOT DISTINCT FROM root.share_targets_json
          AND consent.accepted_at<=statement_timestamp() AND consent.revoked_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM assessment_attempt_consents successor WHERE successor.prior_consent_id=consent.id)))
      AND ${currentRunPopulationAuthoritySql(Prisma.sql`e.id`, 'REPORT_READ', 'CAMPUS_ONLY')}
      AND NOT EXISTS (SELECT 1 FROM organization_access_denies d WHERE d.organization_id=e.organization_id
        AND d.user_id IN (${actorId},subject.user_id,respondent.user_id) AND d.lifted_at IS NULL
        AND d.permission IN ('*','REPORT_READ','REPORT_MEMBER_READ','PROFESSIONAL_REPORT_READ','PSYCHOLOGY_STAFF'))
      AND EXISTS (
        SELECT 1 FROM organization_counselor_client_relationships counselor
        JOIN organization_memberships client ON client.id=counselor.client_membership_id AND client.organization_id=e.organization_id
          AND client.user_id=subject.user_id AND client.valid_from<=statement_timestamp() AND client.valid_until IS NULL
        JOIN organization_persona_grants persona ON persona.membership_id=client.id AND persona.organization_id=e.organization_id
          AND persona.persona='CLIENT' AND persona.revoked_at IS NULL
        WHERE counselor.organization_id=e.organization_id AND counselor.counselor_membership_id=${counselorMembershipId}
          AND counselor.valid_from<=statement_timestamp() AND counselor.valid_until IS NULL
      )
      AND subject.user_id<>${actorId}
      AND (${selection})
  `
}

async function currentProfessionalSource(tx: Prisma.TransactionClient, actorId: string, input: SchoolProfessionalInput, counselorMembershipId: string) {
  const lookup = professionalSourceQuery(actorId, input.organizationId, counselorMembershipId, Prisma.sql`e.id=${input.executionId}`)
  const [row] = await tx.$queryRaw<ProfessionalSource[]>`${lookup} LIMIT 1`
  return row ?? hidden()
}

async function assertDisclosureConsent(tx: Prisma.TransactionClient, plan: CompositePublicationPlanV1, organizationId: string, source: ProfessionalSource) {
  try {
    await assertCognitiveAbilityEducationGuardianCurrent(tx, {
      plan, subjectId: source.subjectUserId, consentId: source.consentId,
      schoolScope: { organizationId, assignmentId: source.assignmentId, executionId: source.executionId, respondentId: source.respondentUserId },
    })
  } catch (error) {
    if (error instanceof CognitiveAbilityAdmissionError) return hidden()
    throw error
  }
}

const professionalMetricNames = [
  'numerator', 'denominator', 'validItems', 'pendingItems', 'medianMs', 'correct', 'valid', 'medianRtMs',
  'forwardNumerator', 'forwardDenominator', 'backwardNumerator', 'backwardDenominator',
  'correctPerMinute', 'regularHits', 'regularTargets', 'randomHits', 'randomTargets',
  'firstNamingRate', 'secondNamingRate', 'delayedCorrect', 'delayedValid', 'recognitionCorrect', 'recognitionValid',
]

function resolveProfessionalSlots(plan: CompositePublicationPlanV1, source: ProfessionalSource) {
  try {
    if (canonicalHash(source.policy) !== source.policyHash) return hidden()
    const rule = validateResultDisclosureContract(source.policy.resultDisclosure).audiences.PROFESSIONAL
    if (rule.mode !== 'INDIVIDUAL_SUMMARY') return hidden()
    const clauses = new Set(rule.metricKeys)
    const allowed = new Map<string, ReadonlySet<string>>()
    for (const slot of plan.slots) {
      if (slot.unitType !== 'COGNITIVE') continue
      const binding = slot.sessionSnapshot.cognitiveAbilityBinding
      if (binding?.entryType !== 'SCHOOL' || binding.assessorMode !== source.mode) continue
      if (!binding.schoolParticipation && (source.mode !== 'SELF' || !source.consentId
        || binding.consentVersion !== source.consentVersion)) continue
      const metrics = professionalMetricNames.filter(metric =>
        clauses.has(`${slot.slotKey}:${metric}`) || (plan.slots.length === 1 && clauses.has(metric)))
      if (metrics.length) allowed.set(slot.slotKey, new Set(metrics))
    }
    return allowed
  } catch {
    return hidden()
  }
}

/** Discovery exposes only the pseudonym, exact available execution and product. */
export async function listCampusCognitiveAbilityProfessionalReports(actor: AuthenticatedPrincipal, organizationId: string) {
  if (actor.accountDomain !== 'SCHOOL') return hidden()
  return prisma.$transaction(async tx => {
    const context = await resolveProtectedFeedbackManagerContext({ principal: actor, organizationId, tx })
    if (context.productDomain !== 'SCHOOL') return hidden()
    const lookup = professionalSourceQuery(actor.userId, organizationId, context.membershipId, Prisma.sql`
      track.frozen_resource_policy#>>'{resultDisclosure,audiences,PROFESSIONAL,mode}'='INDIVIDUAL_SUMMARY'`)
    const rows = await tx.$queryRaw<ProfessionalSource[]>`${lookup} ORDER BY final.completed_at DESC,e.id DESC LIMIT 60`
    const templates = publicTemplatesForDatabase(tx)
    const list = []
    for (const source of rows) {
      try {
        const plan = await loadCompositePublicationPlan(source.publicationHash, templates)
        const permitted = resolveProfessionalSlots(plan, source)
        if (!permitted.size) continue
        const slot = plan.slots.find(candidate => candidate.unitType === 'COGNITIVE' && permitted.has(candidate.slotKey))
        const productId = slot?.unitType === 'COGNITIVE' ? slot.sessionSnapshot.cognitiveAbilityBinding?.productId : undefined
        if (!productId || !cognitiveAbilityProductIds.includes(productId)) continue
        await assertDisclosureConsent(tx, plan, organizationId, source)
        list.push({ executionId: source.executionId, subjectAlias: campusStudentReference(organizationId, source.subjectUserId),
          completedAt: source.completedAt.toISOString(), productId })
        if (list.length > 20) break
      } catch (error) {
        if (!(error instanceof ReportingError) || error.statusCode !== 404) throw error
      }
    }
    return { list: list.slice(0, 20), hasMore: list.length > 20 }
  })
}

/** Current counselor/client entitlement is independent of frozen Run disclosure. */
export async function readCampusCognitiveAbilityProfessionalReport(actor: AuthenticatedPrincipal, input: SchoolProfessionalInput) {
  if (actor.accountDomain !== 'SCHOOL') return hidden()
  return prisma.$transaction(async tx => {
    const context = await resolveProtectedFeedbackManagerContext({ principal: actor, organizationId: input.organizationId, tx })
    if (context.productDomain !== 'SCHOOL') return hidden()
    const source = await currentProfessionalSource(tx, actor.userId, input, context.membershipId)
    const checkCounselor = () => assertProtectedFeedbackManagerAccess({
      principal: actor, organizationId: input.organizationId, subjectUserId: source.subjectUserId, tx,
    })
    await checkCounselor()
    const plan = await loadCompositePublicationPlan(source.publicationHash, publicTemplatesForDatabase(tx))
    const permittedMetricsBySlot = resolveProfessionalSlots(plan, source)
    if (!permittedMetricsBySlot.size) return hidden()
    await assertDisclosureConsent(tx, plan, input.organizationId, source)
    const result = await readCognitiveAbilityNativeFinalReport(tx, {
      plan,
      deriveReview: async slotKey => {
        try {
          return await deriveReasoningReviewOutcome(tx, { organizationId: input.organizationId, attemptId: source.attemptId, slotKey })
        } catch (error) {
          if (error instanceof ReasoningReviewError) {
            if (error.code === 'REASONING_REVIEW_INACTIVE') return null
            return hidden()
          }
          throw error
        }
      },
      authorization: {
        attemptId: source.attemptId, attemptEpoch: source.attemptEpoch, organizationId: input.organizationId,
        audience: 'professional', permittedSlotKeys: new Set(permittedMetricsBySlot.keys()), permittedMetricsBySlot,
      },
    })
    const current = await currentProfessionalSource(tx, actor.userId, input, context.membershipId)
    await checkCounselor()
    if (canonicalHash({ ...current, completedAt: current.completedAt.toISOString() })
      !== canonicalHash({ ...source, completedAt: source.completedAt.toISOString() })) return hidden()
    await assertDisclosureConsent(tx, plan, input.organizationId, current)
    const id = randomUUID()
    await tx.organizationGovernanceAudit.create({ data: {
      id, organizationId: input.organizationId, actorUserId: actor.userId, action: 'COGNITIVE_ABILITY_PROFESSIONAL_REPORT_READ',
      targetType: 'ASSESSMENT_RUN_EXECUTION', targetId: input.executionId, domainEventId: id,
      payload: { publicationHash: source.publicationHash, attemptEpoch: source.attemptEpoch, reportHash: canonicalHash(result) },
    } })
    return result
  })
}

export function cognitiveAbilityParentProductId(tool: { family: string; key: string } | undefined) {
  return tool?.family === 'BUNDLE' ? cognitiveAbilityProductIds.find(id => id === tool.key) : undefined
}

/** Parent Portal owns the publication, current link, consent, and audited read. */
export async function readCampusCognitiveAbilityParentReport(actor: AuthenticatedPrincipal, input: SchoolParentInput) {
  if (actor.accountDomain !== 'SCHOOL' || actor.role !== 'PARENT') return hidden()
  const { publishedTool, ...report } = await parentPortalService.readReport(actor, input.childId, input.artifactId, cognitiveAbilityProductIds)
  const productId = cognitiveAbilityParentProductId(publishedTool)
  if (!productId) return hidden()
  return { ...report, productId, referenceMode: 'none' as const }
}
