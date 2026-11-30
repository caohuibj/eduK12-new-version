import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { decryptCompactField, encryptCompactField } from '../../assessment-runtime/compact-field-codec'
import { listEducationAuthoringMemberCandidates, resolveEducationProductMemberScope } from '../../organization/educationProductAccess'
import { scoreControlledReasoningTranscript } from './checkpoint'
import {
  makeRatingArtifact, ratingArtifactSchema, reasoningAdjudication, redactionSchema, reviewHash, reviewPoint,
  type ReasoningRating, type ReasoningReviewTask, type ReviewPosition,
} from './review-model'
import {
  authorizeReasoningReviewSlot, completedReasoningReviewJoins, currentReasoningReviewAuthority, conflictReview, denyReview, inactiveReview,
  ReasoningReviewError,
  loadReasoningReviewFinal, readReasoningFinalAnchor, reasoningReviewScopeSchema, type ReasoningReviewScope,
} from './review-source'

const bytes = 24 * 1024
const id = z.string().min(1).max(160)
export const assignReasoningReviewSchema = reasoningReviewScopeSchema.extend({
  itemId: id,
  sourceArtifactHash: reviewHash,
  raters: z.array(id).min(1).max(3),
  deidentified: z.literal(true),
  redactions: z.array(redactionSchema).max(24),
}).strict()
export const submitReasoningRatingSchema = z.object({
  artifactDigest: reviewHash,
  rubricVersion: id,
  points: reviewPoint,
}).strict()

type ReviewRow = {
  id: string; organizationId: string; attemptId: string; epoch: number; slotKey: string; itemId: string; taskId: ReasoningReviewTask
  rawHash: string; bindingHash: string; artifactDigest: string; artifactCipher: string; rubricVersion: string
  first: string; second: string | null; third: string | null; assignedBy: string
}
type RatingRow = { reviewId: string; position: number; actor: string; digest: string; cipher: string }
const columns = Prisma.sql`r.id, r.organization_id AS "organizationId", r.attempt_id AS "attemptId", r.attempt_epoch AS epoch,
  r.slot_key AS "slotKey", r.item_id AS "itemId", r.task_id AS "taskId", r.raw_hash AS "rawHash", r.binding_hash AS "bindingHash",
  r.artifact_digest AS "artifactDigest", r.artifact_cipher AS "artifactCipher", r.rubric_version AS "rubricVersion",
  r.first_rater_id AS first, r.second_rater_id AS second, r.adjudicator_id AS third, r.assigned_by_id AS "assignedBy"`

async function manager(tx: Prisma.TransactionClient, organizationId: string, actorId: string) {
  return (await resolveEducationProductMemberScope({ actorUserId: actorId, organizationId, product: 'HUISCHOOL' }, tx))?.productAdmin === true
}
async function rater(tx: Prisma.TransactionClient, organizationId: string, actorId: string) {
  const scope = await resolveEducationProductMemberScope({
    actorUserId: actorId, organizationId, product: 'HUISCHOOL', requiredCapability: 'PSYCHOLOGY_STAFF',
  }, tx)
  return scope && Boolean(await tx.user.findFirst({
    where: { id: actorId, role: 'TEACHER', teacherApproved: true, accountDomain: 'SCHOOL' }, select: { id: true },
  }))
}
async function assertManager(tx: Prisma.TransactionClient, organizationId: string, actorId: string) {
  if (!await manager(tx, organizationId, actorId)) return denyReview()
}

export async function listReasoningReviewRaters(tx: Prisma.TransactionClient, actorId: string, input: {
  organizationId: string; page: number; q: string
}) {
  await assertManager(tx, input.organizationId, actorId)
  const { list, hasMore } = await listEducationAuthoringMemberCandidates({ ...input, product: 'HUISCHOOL' }, tx)
  const eligible = await tx.user.findMany({
    where: { id: { in: list.map(row => row.userId) }, role: 'TEACHER', teacherApproved: true, accountDomain: 'SCHOOL' },
    select: { id: true },
  })
  const eligibleIds = new Set(eligible.map(row => row.id))
  return { hasMore, raters: list.filter(row => eligibleIds.has(row.userId)) }
}

function decodeArtifact(review: ReviewRow) {
  const artifact = ratingArtifactSchema.parse(decryptCompactField(review.artifactCipher, bytes))
  if (canonicalHash(artifact) !== review.artifactDigest || artifact.taskId !== review.taskId || artifact.itemId !== review.itemId
    || artifact.rubricVersion !== review.rubricVersion || artifact.sourceRawHash !== review.rawHash
    || artifact.bindingHash !== review.bindingHash) return conflictReview()
  return artifact
}
const pointRecord = z.object({
  reviewId: id, artifactDigest: reviewHash, position: z.union([z.literal(1), z.literal(2), z.literal(3)]), actorId: id,
  points: reviewPoint,
}).strict()

function ratingPosition(review: ReviewRow, actorId: string): ReviewPosition {
  if (review.first === actorId) return 1
  if (review.second === actorId) return 2
  if (review.third === actorId) return 3
  return denyReview()
}
function decipherRating(review: ReviewRow, record: RatingRow) {
  const rating = pointRecord.parse(decryptCompactField(record.cipher, bytes))
  if (rating.reviewId !== review.id || record.reviewId !== review.id || rating.artifactDigest !== review.artifactDigest
    || rating.position !== record.position || rating.actorId !== record.actor
    || ratingPosition(review, rating.actorId) !== rating.position || canonicalHash(rating) !== record.digest
    || (review.taskId === 'T03' && (rating.position !== 1 || rating.points === 2))) return conflictReview()
  return rating
}
async function readRatings(tx: Prisma.TransactionClient, ids: readonly string[]) {
  if (!ids.length) return []
  return tx.$queryRaw<RatingRow[]>`
    SELECT review_id AS "reviewId", position, actor_id AS actor, rating_digest AS digest, rating_cipher AS cipher
    FROM cognitive_ability_reasoning_ratings WHERE review_id IN (${Prisma.join([...ids])})
    ORDER BY review_id, position
  `
}
function reviewsFor(review: ReviewRow, records: readonly RatingRow[]) {
  return new Map(records.filter(row => row.reviewId === review.id).map(row => {
    const rating = decipherRating(review, row)
    return [rating.position, rating.points] as const
  }))
}

export async function listReasoningReviewCandidates(tx: Prisma.TransactionClient, actorId: string, scope: ReasoningReviewScope) {
  await assertManager(tx, scope.organizationId, actorId)
  const source = await loadReasoningReviewFinal(tx, scope, true)
  const assigned = await tx.$queryRaw<{ itemId: string }[]>`
    SELECT item_id AS "itemId" FROM cognitive_ability_reasoning_reviews
    WHERE attempt_id = ${scope.attemptId} AND organization_id = ${scope.organizationId}
      AND attempt_epoch = ${source.anchor.epoch} AND slot_key = ${scope.slotKey}
  `
  const assignedIds = new Set(assigned.map(row => row.itemId))
  return source.candidates.map(({ item }) => ({ itemId: item.itemId, taskId: source.task, assigned: assignedIds.has(item.itemId) }))
}

export async function readReasoningReviewCandidate(
  tx: Prisma.TransactionClient, actorId: string, scope: ReasoningReviewScope, itemId: string,
) {
  await assertManager(tx, scope.organizationId, actorId)
  const source = await loadReasoningReviewFinal(tx, scope, true)
  const candidate = source.candidates.find(({ item }) => item.itemId === itemId)
  if (!candidate) return inactiveReview()
  const [assigned] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM cognitive_ability_reasoning_reviews
    WHERE attempt_id = ${scope.attemptId} AND organization_id = ${scope.organizationId}
      AND attempt_epoch = ${source.anchor.epoch} AND slot_key = ${scope.slotKey} AND item_id = ${itemId}
    LIMIT 1
  `
  if (assigned) return inactiveReview()
  return { itemId, taskId: source.task, prompt: candidate.item.prompt, response: candidate.response,
    sourceArtifactHash: candidate.artifactHash, assigned: false as const, ratersRequired: source.task === 'T03' ? 1 as const : 3 as const }
}

export async function assignReasoningReview(tx: Prisma.TransactionClient, actorId: string, input: z.infer<typeof assignReasoningReviewSchema>) {
  await assertManager(tx, input.organizationId, actorId)
  const source = await loadReasoningReviewFinal(tx, input, true)
  const candidate = source.candidates.find(({ item }) => item.itemId === input.itemId)
  if (!candidate) return inactiveReview()
  if (input.sourceArtifactHash !== candidate.artifactHash || input.raters.length !== (source.task === 'T03' ? 1 : 3)
    || new Set(input.raters).size !== input.raters.length
    || input.raters.some(id => [actorId, source.anchor.examinerId, source.anchor.studentId].includes(id))) return conflictReview()
  for (const id of input.raters) {
    if (!await rater(tx, input.organizationId, id)) return denyReview()
  }
  let record: ReturnType<typeof makeRatingArtifact>
  try {
    record = makeRatingArtifact({ item: candidate.item, response: candidate.response, rawHash: source.anchor.rawHash,
      bindingHash: source.binding.bindingHash, redactions: input.redactions })
  } catch {
    return conflictReview()
  }
  const reviewId = randomUUID()
  const [first, second = null, third = null] = input.raters
  const cipher = encryptCompactField(record.artifact, bytes)
  const [inserted] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO cognitive_ability_reasoning_reviews
      (id, organization_id, attempt_id, attempt_epoch, slot_key, item_id, task_id, raw_hash, binding_hash,
       artifact_digest, artifact_cipher, rubric_version, first_rater_id, second_rater_id, adjudicator_id, assigned_by_id)
    VALUES (${reviewId}, ${input.organizationId}, ${input.attemptId}, ${source.anchor.epoch}, ${input.slotKey}, ${input.itemId}, ${source.task},
       ${source.anchor.rawHash}, ${source.binding.bindingHash}, ${record.digest}, ${cipher}, ${record.artifact.rubricVersion},
       ${first}, ${second}, ${third}, ${actorId})
    ON CONFLICT (attempt_id, attempt_epoch, slot_key, item_id) DO NOTHING
    RETURNING id
  `
  if (inserted) return { reviewId: inserted.id, replayed: false }
  const [prior] = await tx.$queryRaw<ReviewRow[]>`
    SELECT ${columns} FROM cognitive_ability_reasoning_reviews r
    WHERE r.attempt_id = ${input.attemptId} AND r.attempt_epoch = ${source.anchor.epoch}
      AND r.slot_key = ${input.slotKey} AND r.item_id = ${input.itemId}
  `
  if (!prior || prior.organizationId !== input.organizationId || prior.artifactDigest !== record.digest
    || prior.first !== first || prior.second !== second || prior.third !== third || prior.assignedBy !== actorId) return conflictReview()
  decodeArtifact(prior)
  return { reviewId: prior.id, replayed: true }
}

export async function listReasoningReviewQueue(tx: Prisma.TransactionClient, actorId: string, organizationId: string, page: number) {
  const mayAssign = await manager(tx, organizationId, actorId)
  if (!await rater(tx, organizationId, actorId)) {
    if (!mayAssign) return denyReview()
    return { mayAssign, reviews: [], hasMore: false }
  }
  const reviews = await tx.$queryRaw<ReviewRow[]>`
    SELECT ${columns} FROM cognitive_ability_reasoning_reviews r
    JOIN composite_assessment_attempts p ON p.id = r.attempt_id
    ${completedReasoningReviewJoins}
    WHERE r.organization_id = ${organizationId} AND e.organization_id = r.organization_id
      AND p.attempt_epoch = r.attempt_epoch AND f.raw_hash = r.raw_hash
      AND ${currentReasoningReviewAuthority}
      AND ${actorId} IN (r.first_rater_id, r.second_rater_id, r.adjudicator_id)
    ORDER BY r.created_at DESC, r.id
    LIMIT 51 OFFSET ${(page - 1) * 50}
  `
  const current = reviews.slice(0, 50)
  const authorized = new Map<string, boolean>()
  const sourceKey = (review: ReviewRow) => JSON.stringify([review.attemptId, review.slotKey, review.epoch, review.bindingHash, review.rawHash])
  for (const review of [...current].sort((a, b) => sourceKey(a).localeCompare(sourceKey(b)))) {
    const key = sourceKey(review)
    if (authorized.has(key)) continue
    try {
      const anchor = await readReasoningFinalAnchor(tx, review, { raw: false, lock: true })
      const { binding } = await authorizeReasoningReviewSlot(tx, review, anchor)
      authorized.set(key, anchor.epoch === review.epoch && anchor.rawHash === review.rawHash && binding.bindingHash === review.bindingHash)
    } catch (cause) {
      if (!(cause instanceof ReasoningReviewError)) throw cause
      authorized.set(key, false)
    }
  }
  const eligible = current.filter(review => authorized.get(sourceKey(review)))
  const ratings = await readRatings(tx, eligible.map(review => review.id))
  return { mayAssign, hasMore: reviews.length > 50, reviews: eligible.flatMap(review => {
    const mine = ratingPosition(review, actorId)
    const scores = reviewsFor(review, ratings)
    if (mine === 3 && !reasoningAdjudication(scores).disputed) return []
    return [{ id: review.id, taskId: review.taskId, kind: mine === 3 ? 'ADJUDICATION' as const : 'RATING' as const, submitted: scores.has(mine) }]
  }) }
}

async function scopedReview(tx: Prisma.TransactionClient, actorId: string, reviewId: string, lock: boolean) {
  const [lookup] = await tx.$queryRaw<ReviewRow[]>`
    SELECT ${columns} FROM cognitive_ability_reasoning_reviews r
    WHERE r.id = ${reviewId} AND ${actorId} IN (r.first_rater_id, r.second_rater_id, r.adjudicator_id)
  `
  if (!lookup || !await rater(tx, lookup.organizationId, actorId)) return denyReview()
  // Hold the assignment and both consent rows through decryption and the response read.
  const anchor = await readReasoningFinalAnchor(tx, lookup, { raw: false, lock: true })
  if (anchor.epoch !== lookup.epoch || anchor.rawHash !== lookup.rawHash
    || [anchor.studentId, anchor.examinerId, lookup.assignedBy].includes(actorId)) return conflictReview()
  const { binding } = await authorizeReasoningReviewSlot(tx, lookup, anchor)
  if (binding.bindingHash !== lookup.bindingHash) return conflictReview()
  const [review] = lock ? await tx.$queryRaw<ReviewRow[]>`
    SELECT ${columns} FROM cognitive_ability_reasoning_reviews r
    WHERE r.id = ${reviewId} FOR UPDATE
  ` : [lookup]
  if (!review || canonicalHash(review) !== canonicalHash(lookup)) return conflictReview()
  if (!await rater(tx, review.organizationId, actorId)) return denyReview()
  const artifact = decodeArtifact(review)
  const scores = reviewsFor(review, await readRatings(tx, [review.id]))
  const position = ratingPosition(review, actorId)
  if (position === 3 && !reasoningAdjudication(scores).disputed) return inactiveReview()
  return { review, artifact, scores, position }
}

export async function readReasoningReview(tx: Prisma.TransactionClient, actorId: string, reviewId: string) {
  const { review, artifact, scores, position } = await scopedReview(tx, actorId, reviewId, false)
  return {
    id: review.id, taskId: review.taskId, rubricVersion: artifact.rubricVersion, artifactDigest: review.artifactDigest,
    prompt: artifact.prompt, response: artifact.response, anchors: artifact.anchors, submitted: scores.has(position),
    kind: position === 3 ? 'ADJUDICATION' as const : 'RATING' as const,
  }
}

export async function submitReasoningRating(tx: Prisma.TransactionClient, actorId: string, reviewId: string,
  input: z.infer<typeof submitReasoningRatingSchema>,
) {
  const { review, scores, position } = await scopedReview(tx, actorId, reviewId, true)
  if (input.artifactDigest !== review.artifactDigest || input.rubricVersion !== review.rubricVersion
    || (review.taskId === 'T03' && input.points === 2)) return conflictReview()
  if (scores.has(position)) {
    if (scores.get(position) !== input.points) return conflictReview()
    return { accepted: true, replayed: true }
  }
  const rating = { reviewId, position, artifactDigest: review.artifactDigest, actorId, points: input.points }
  await tx.$executeRaw`
    INSERT INTO cognitive_ability_reasoning_ratings (review_id, position, actor_id, rating_digest, rating_cipher)
    VALUES (${reviewId}, ${position}, ${actorId}, ${canonicalHash(rating)}, ${encryptCompactField(rating, bytes)})
  `
  return { accepted: true, replayed: false }
}

function participantRating(actor: string | null, points: ReasoningRating | undefined) {
  return actor && points !== undefined ? { raterId: actor, points } : undefined
}

/** Existing report owners may call this only after establishing exact attempt/slot visibility. */
export async function deriveReasoningReviewOutcome(tx: Prisma.TransactionClient, scope: ReasoningReviewScope) {
  const source = await loadReasoningReviewFinal(tx, scope, true)
  const reviews = await tx.$queryRaw<ReviewRow[]>`
    SELECT ${columns} FROM cognitive_ability_reasoning_reviews r
    WHERE r.organization_id = ${scope.organizationId} AND r.attempt_id = ${scope.attemptId}
      AND r.attempt_epoch = ${source.anchor.epoch} AND r.slot_key = ${scope.slotKey}
  `
  if (reviews.length > source.candidates.length) return conflictReview()
  const ratings = await readRatings(tx, reviews.map(review => review.id))
  const bound = reviews.flatMap<unknown>(review => {
    const artifact = decodeArtifact(review)
    if (artifact.bindingHash !== source.binding.bindingHash || artifact.sourceRawHash !== source.anchor.rawHash
      || !source.candidates.some(candidate => candidate.itemId === review.itemId && candidate.artifactHash === artifact.source))
      return conflictReview()
    const scores = reviewsFor(review, ratings)
    const base = { itemId: review.itemId, artifactHash: artifact.source, rubricVersion: artifact.rubricVersion }
    if (review.taskId === 'T03') return scores.has(1) ? [{ ...base, kind: 'FACT', raterId: review.first, points: scores.get(1) }] : []
    return [{ ...base, kind: 'BLIND', first: participantRating(review.first, scores.get(1)),
      second: participantRating(review.second, scores.get(2)), third: participantRating(review.third, scores.get(3)) }]
  })
  const { raw, quality } = scoreControlledReasoningTranscript(source.task, source.material, source.transcript, source.binding.bindingHash, bound)
  const receipt = {
    schemaVersion: 1 as const, taskId: source.task, bindingHash: source.binding.bindingHash, sourceRawHash: source.anchor.rawHash,
    pendingItems: quality.pendingItems, validItems: quality.validItems, missingItems: quality.missingItems,
    numerator: quality.status === 'VALID' ? raw.numerator : null,
    denominator: quality.status === 'VALID' ? raw.denominator : null, status: quality.status, scaled: null,
  }
  const exactRatingDigests = ratings.map(row => row.digest).sort()
  return { ...receipt, derivedHash: canonicalHash({ receipt, ratings: exactRatingDigests }) }
}

export async function readReasoningReviewOutcome(tx: Prisma.TransactionClient, actorId: string, scope: ReasoningReviewScope) {
  await assertManager(tx, scope.organizationId, actorId)
  return deriveReasoningReviewOutcome(tx, scope)
}
