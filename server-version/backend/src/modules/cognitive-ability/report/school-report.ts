import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../config/database'
import type { AuthenticatedPrincipal } from '../../../types'
import { currentRunPopulationAuthoritySql } from '../../assessment-run/currentPopulationAuthority'
import { validateResultDisclosureContract } from '../../assessment-policy/result-disclosure'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { loadCompositePublicationPlan, type CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { readParentReportSource } from '../../parent-portal/source'
import { parentPortalService } from '../../parent-portal/service'
import { assertProtectedFeedbackManagerAccess } from '../../reporting/protectedFeedback'
import { reportingFail } from '../../reporting/types'
import { cognitiveAbilityProductIds } from '../contract/manifest'
import { ReasoningReviewError } from '../reasoning/review-source'
import { deriveReasoningReviewOutcome } from '../reasoning/review.service'
import { readCognitiveAbilityNativeFinalReport } from './native-final'

type SchoolProfessionalInput = { organizationId: string; executionId: string }
type SchoolParentInput = { childId: string; artifactId: string }
type ProfessionalSource = {
  attemptId: string
  attemptEpoch: number
  publicationHash: string
  consentVersion: string
  subjectUserId: string
  policy: Record<string, unknown>
  policyHash: string
}

function hidden(): never {
  return reportingFail('CAMPUS_REPORT_NOT_FOUND', 'campus report not found', 404)
}

async function currentProfessionalSource(tx: Prisma.TransactionClient, actorId: string, input: SchoolProfessionalInput) {
  const [row] = await tx.$queryRaw<ProfessionalSource[]>`
    SELECT attempt.id AS "attemptId", attempt.attempt_epoch AS "attemptEpoch",
      attempt.publication_hash AS "publicationHash", subject.user_id AS "subjectUserId",
      consent.consent_version AS "consentVersion", track.frozen_resource_policy AS policy,
      track.resource_policy_hash AS "policyHash"
    FROM assessment_run_executions e
    JOIN assessment_runs run ON run.id=e.run_id AND run.organization_id=e.organization_id
      AND run.status IN ('PUBLISHED','CLOSED')
    JOIN organizations org ON org.id=e.organization_id AND org.product_domain='SCHOOL' AND org.status='ACTIVE'
    JOIN assessment_run_tracks track ON track.id=e.track_id AND track.run_id=e.run_id AND track.organization_id=e.organization_id
    JOIN assessment_run_actor_snapshots subject ON subject.id=e.subject_actor_snapshot_id AND subject.run_id=e.run_id
      AND subject.organization_id=e.organization_id AND subject.actor_role='STUDENT' AND subject.provenance_kind='ORG_MEMBER'
    JOIN assessment_run_actor_snapshots respondent ON respondent.id=e.respondent_actor_snapshot_id AND respondent.run_id=e.run_id
      AND respondent.organization_id=e.organization_id AND respondent.user_id=subject.user_id AND respondent.actor_role='STUDENT'
    JOIN composite_assessment_attempts attempt ON attempt.id=e.runtime_binding_ref AND attempt.status='COMPLETED'
      AND attempt.subject_user_id=subject.user_id AND attempt.respondent_user_id=subject.user_id AND attempt.user_id=subject.user_id
      AND attempt.delivery_mode='FINAL_ONLY' AND NOT attempt.receipt_only AND attempt.publication_hash IS NOT NULL
    JOIN relational_assessment_assignments assignment ON assignment.id=e.relational_assignment_id AND assignment.id=attempt.assignment_ref
      AND assignment.subject_user_id=subject.user_id AND assignment.respondent_user_id=subject.user_id
      AND assignment.relationship_kind='SELF' AND assignment.perspective='SELF_REPORT' AND assignment.policy_domain='ORGANIZATION_RUN'
      AND assignment.status='COMPLETED'
    JOIN assessment_attempt_consents consent ON consent.id=attempt.consent_id AND consent.id=assignment.consent_id
      AND consent.subject_user_id=subject.user_id AND consent.respondent_user_id=subject.user_id
      AND consent.accepted_at IS NOT NULL AND consent.revoked_at IS NULL
    WHERE e.id=${input.executionId} AND e.organization_id=${input.organizationId}
      AND e.status='COMPLETED' AND e.runtime_binding_kind='COMPOSITE'
      AND ${currentRunPopulationAuthoritySql(Prisma.sql`e.id`, 'REPORT_READ', 'CAMPUS_ONLY')}
      AND NOT EXISTS (SELECT 1 FROM assessment_attempt_consents successor WHERE successor.prior_consent_id=consent.id)
      AND NOT EXISTS (SELECT 1 FROM organization_access_denies d WHERE d.organization_id=e.organization_id
        AND d.user_id IN (${actorId},subject.user_id) AND d.lifted_at IS NULL
        AND d.permission IN ('*','REPORT_READ','REPORT_MEMBER_READ','PROFESSIONAL_REPORT_READ','PSYCHOLOGY_STAFF'))
    LIMIT 1
  `
  return row ?? hidden()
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
      if (binding?.entryType !== 'SCHOOL' || binding.consentVersion !== source.consentVersion) continue
      const metrics = professionalMetricNames.filter(metric =>
        clauses.has(`${slot.slotKey}:${metric}`) || (plan.slots.length === 1 && clauses.has(metric)))
      if (metrics.length) allowed.set(slot.slotKey, new Set(metrics))
    }
    return allowed
  } catch {
    return hidden()
  }
}

/** Current counselor/client entitlement is independent of frozen Run disclosure. */
export async function readCampusCognitiveAbilityProfessionalReport(actor: AuthenticatedPrincipal, input: SchoolProfessionalInput) {
  if (actor.accountDomain !== 'SCHOOL') return hidden()
  return prisma.$transaction(async tx => {
    const source = await currentProfessionalSource(tx, actor.userId, input)
    const checkCounselor = () => assertProtectedFeedbackManagerAccess({
      principal: actor, organizationId: input.organizationId, subjectUserId: source.subjectUserId, tx,
    })
    await checkCounselor()
    const plan = await loadCompositePublicationPlan(source.publicationHash, publicTemplatesForDatabase(tx))
    const permittedMetricsBySlot = resolveProfessionalSlots(plan, source)
    if (!permittedMetricsBySlot.size) return hidden()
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
    const current = await currentProfessionalSource(tx, actor.userId, input)
    await checkCounselor()
    if (canonicalHash(current) !== canonicalHash(source)) return hidden()
    const id = randomUUID()
    await tx.organizationGovernanceAudit.create({ data: {
      id, organizationId: input.organizationId, actorUserId: actor.userId, action: 'COGNITIVE_ABILITY_PROFESSIONAL_REPORT_READ',
      targetType: 'ASSESSMENT_RUN_EXECUTION', targetId: input.executionId, domainEventId: id,
      payload: { publicationHash: source.publicationHash, attemptEpoch: source.attemptEpoch, reportHash: canonicalHash(result) },
    } })
    return result
  })
}

/** Parent Portal owns the publication, current link, consent, and audited read. */
export async function readCampusCognitiveAbilityParentReport(actor: AuthenticatedPrincipal, input: SchoolParentInput) {
  if (actor.accountDomain !== 'SCHOOL' || actor.role !== 'PARENT') return hidden()
  const { childId, artifactId } = input
  const source = await readParentReportSource(artifactId)
  const key = source.projection.toolRef?.family === 'BUNDLE' ? source.projection.toolRef.key : null
  const productId = cognitiveAbilityProductIds.find(id => id === key)
  if (source.subjectUserId !== childId || !source.publicationId || !source.publicationHash || !productId) return hidden()
  const report = await parentPortalService.readReport(actor, childId, artifactId)
  const expected = source.projection
  if (report.title !== expected.title || report.mode !== expected.policy.mode
    || report.summary !== expected.summary || canonicalHash(report.blocks) !== canonicalHash(expected.blocks)) return hidden()
  return { ...report, productId, referenceMode: 'none' as const }
}
