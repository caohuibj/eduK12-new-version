import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { boundCompositeConsentSql } from '../../assessment-run/boundCompositeContinuation'
import { decodeCompositeFinalRaw, decodeCompositeUnitSeeds } from '../../assessment-runtime/composite-final.codec'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { safeParseTrialEnvelope } from '../../cognitive/v2/trial-envelope'
import { parseFrozenCognitiveAbilityBinding } from '../contract/freeze'
import { CognitiveAbilityAdmissionError } from '../contract/admission'
import { assertCognitiveAbilityEducationGuardianCurrent } from '../runtime/entry-admission-guardian'
import { controlledReasoningTranscriptSchema, scoreControlledReasoningTranscript } from './checkpoint'
import type { ReasoningItem } from './items'
import { controlledReasoningForm, loadControlledReasoningMaterial, resolveControlledReasoningTask } from './material'
import { reasoningReviewTaskSchema, type ReasoningReviewTask } from './review-model'
import { reasoningReviewArtifact, scoreReasoningItems } from './scoring'

const id = z.string().min(1).max(160)
export const reasoningReviewScopeSchema = z.object({
  organizationId: id,
  attemptId: id,
  slotKey: z.string().min(1).max(240),
}).strict()
export type ReasoningReviewScope = z.infer<typeof reasoningReviewScopeSchema>

type ReviewCode = 'REASONING_REVIEW_DENIED' | 'REASONING_REVIEW_CONFLICT' | 'REASONING_REVIEW_INACTIVE'
export class ReasoningReviewError extends Error {
  readonly statusCode: 403 | 409
  constructor(readonly code: ReviewCode) {
    const messages: Record<ReviewCode, string> = {
      REASONING_REVIEW_DENIED: '当前账号没有此复核权限。',
      REASONING_REVIEW_CONFLICT: '复核材料、评分版本或已有记录不一致。',
      REASONING_REVIEW_INACTIVE: '当前答卷或评分环节不可用。',
    }
    super(messages[code])
    this.name = 'ReasoningReviewError'
    this.statusCode = code === 'REASONING_REVIEW_DENIED' ? 403 : 409
  }
}
export const denyReview = (): never => { throw new ReasoningReviewError('REASONING_REVIEW_DENIED') }
export const conflictReview = (): never => { throw new ReasoningReviewError('REASONING_REVIEW_CONFLICT') }
export const inactiveReview = (): never => { throw new ReasoningReviewError('REASONING_REVIEW_INACTIVE') }

/** Current consent and exact tenant/run must hold even after FINAL. */
export const completedReasoningReviewJoins = Prisma.sql`
  JOIN assessment_run_executions e ON e.runtime_binding_ref = p.id AND e.runtime_binding_kind = 'COMPOSITE'
  JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id
    AND a.id = p.assignment_ref AND a.episode_id = p.episode_id
  JOIN composite_attempt_finals f ON f.attempt_id = p.id AND f.attempt_epoch = p.attempt_epoch
  JOIN assessment_attempt_consents c ON c.id = p.consent_id
  JOIN assessment_attempt_consents issued ON issued.id = a.consent_id
`
export const currentReasoningReviewAuthority = Prisma.sql`
  e.status = 'COMPLETED' AND p.status = 'COMPLETED' AND a.status = 'COMPLETED' AND a.revoked_at IS NULL
  AND EXISTS (SELECT 1 FROM campus_activity_runs r WHERE r.organization_id = e.organization_id AND r.run_id = e.run_id)
  AND a.subject_role = 'STUDENT' AND a.respondent_role = 'TEACHER'
  AND p.subject_user_id = a.subject_user_id AND p.respondent_user_id = a.respondent_user_id
  AND p.user_id = a.respondent_user_id AND a.subject_user_id <> a.respondent_user_id
  AND a.policy_domain = 'ORGANIZATION_RUN'
  AND ${boundCompositeConsentSql(Prisma.sql`a`, Prisma.sql`p`)}
  AND c.respondent_type = 'TEACHER' AND c.respondent_type = issued.respondent_type
  AND c.consent_version = issued.consent_version AND c.purpose = issued.purpose
  AND c.visibility_scope = issued.visibility_scope AND c.share_targets_json IS NOT DISTINCT FROM issued.share_targets_json
  AND c.accepted_at <= statement_timestamp()
  AND NOT EXISTS (SELECT 1 FROM assessment_attempt_consents successor WHERE successor.prior_consent_id = c.id)
  AND p.publication_hash IS NOT NULL AND p.unit_seeds_encrypted IS NOT NULL
`

export async function readReasoningFinalAnchor(tx: Prisma.TransactionClient, scope: Pick<ReasoningReviewScope, 'organizationId' | 'attemptId'>,
  options: { raw: boolean; lock?: boolean },
) {
  type Row = {
    epoch: number; publicationHash: string; seedEnvelope: string; bundleId: string; rawHash: string; rawCipher: string | null
    studentId: string; examinerId: string; consentVersion: string; consentId: string
    assignmentId: string; executionId: string
  }
  const [row] = await tx.$queryRaw<Row[]>`
    SELECT p.attempt_epoch AS epoch, p.publication_hash AS "publicationHash", p.unit_seeds_encrypted AS "seedEnvelope",
      p.composite_assessment_id AS "bundleId", f.raw_hash AS "rawHash",
      CASE WHEN ${options.raw} THEN f.raw_cipher ELSE NULL END AS "rawCipher",
      a.subject_user_id AS "studentId", a.respondent_user_id AS "examinerId", c.consent_version AS "consentVersion",
      c.id AS "consentId", a.id AS "assignmentId", e.id AS "executionId"
    FROM composite_assessment_attempts p
    ${completedReasoningReviewJoins}
    WHERE p.id = ${scope.attemptId} AND e.organization_id = ${scope.organizationId}
      AND ${currentReasoningReviewAuthority}
    ${options.lock ? Prisma.sql`FOR SHARE OF p, a, e, c, issued` : Prisma.empty}
  `
  return row ?? denyReview()
}

export async function authorizeReasoningReviewSlot(
  tx: Prisma.TransactionClient, scope: ReasoningReviewScope, anchor: Awaited<ReturnType<typeof readReasoningFinalAnchor>>,
) {
  const publication = await loadCompositePublicationPlan(anchor.publicationHash, publicTemplatesForDatabase(tx))
  const slot = publication.slots.find(candidate => candidate.slotKey === scope.slotKey)
  if (slot?.unitType !== 'COGNITIVE' || publication.compositeId !== anchor.bundleId) return conflictReview()
  const { engineVersion, scoringVersion, cognitiveAbilityBinding } = slot.sessionSnapshot
  const parsedTask = reasoningReviewTaskSchema.safeParse(resolveControlledReasoningTask(slot.testType, engineVersion, scoringVersion))
  const binding = parseFrozenCognitiveAbilityBinding(cognitiveAbilityBinding)
  if (!parsedTask.success || !binding || binding.taskId !== parsedTask.data
    || binding.entryType !== 'SCHOOL' || binding.assessorMode !== 'EXAMINER'
    || (!binding.schoolParticipation && binding.consentVersion !== anchor.consentVersion)) return conflictReview()
  try {
    const participation = {
      plan: publication, subjectId: anchor.studentId, consentId: anchor.consentId,
      schoolScope: { organizationId: scope.organizationId, assignmentId: anchor.assignmentId,
        executionId: anchor.executionId, respondentId: anchor.examinerId },
    }
    await assertCognitiveAbilityEducationGuardianCurrent(tx, participation)
  } catch (cause) {
    if (cause instanceof CognitiveAbilityAdmissionError) return denyReview()
    throw cause
  }
  return { slot, binding, task: parsedTask.data }
}

export async function loadReasoningReviewFinal(tx: Prisma.TransactionClient, scope: ReasoningReviewScope, lock = false) {
  const anchor = await readReasoningFinalAnchor(tx, scope, { raw: true, lock })
  if (!anchor.rawCipher) return conflictReview()
  const { slot, binding, task } = await authorizeReasoningReviewSlot(tx, scope, anchor)
  const { config } = slot.sessionSnapshot
  const material = loadControlledReasoningMaterial(task, config)
  const form = controlledReasoningForm(task, material, binding)
  const raw = decodeCompositeFinalRaw(anchor.rawCipher, anchor.rawHash)
  const seeds = decodeCompositeUnitSeeds(anchor.seedEnvelope)
  const unit = raw.units[scope.slotKey]
  if (!unit || unit.unitType !== 'COGNITIVE' || unit.itemId !== slot.itemId || unit.trials.length !== 1
    || raw.attemptId !== scope.attemptId || raw.attemptEpoch !== anchor.epoch
    || seeds.attemptId !== scope.attemptId || seeds.attemptEpoch !== anchor.epoch
    || seeds.seeds[scope.slotKey] !== unit.randomSeed) return conflictReview()
  const envelope = safeParseTrialEnvelope(unit.trials[0])
  if (!envelope.success || envelope.data.trialIndex !== 0 || envelope.data.phase !== 'test') return conflictReview()
  const transcript = controlledReasoningTranscriptSchema.parse(envelope.data.payload)
  scoreControlledReasoningTranscript(task, material, transcript, binding.bindingHash)

  const candidates = transcript.state.observations.flatMap(({ observation }) => {
    if (observation.status !== 'ANSWER') return []
    const item = form.items.get(observation.itemId) as Extract<ReasoningItem, { taskId: ReasoningReviewTask }> | undefined
    if (!item || item.taskId !== task) return conflictReview()
    const score = scoreReasoningItems({ taskId: task, items: [item], observations: [observation] })
    if (score.quality.status !== 'PENDING_REVIEW') return []
    return [{ item, ...reasoningReviewArtifact(item, observation.answer) }]
  })
  return { anchor, binding, material, task, transcript, candidates }
}
