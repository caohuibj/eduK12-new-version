import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { currentRunPopulationAuthoritySql } from '../../assessment-run/currentPopulationAuthority'
import type { ReportingPrincipal } from '../../reporting/authorization'
import { assertProtectedFeedbackManagerAccess } from '../../reporting/protectedFeedback'
import { ReportingError } from '../../reporting/types'
import { assertSupportRehearsal } from '../support/admission.service'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { decryptCompactField, encryptCompactField } from '../../assessment-runtime/compact-field-codec'
import { decodeCompositeFinalRaw, decodeCompositeUnitSeeds } from '../../assessment-runtime/composite-final.codec'
import { loadCompositePublicationPlan } from '../../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../../assessment-runtime/public-templates'
import { RelationalAssessmentError } from '../../assessment-relational/errors'
import { createSqlRelationalAssignmentRepository } from '../../assessment-relational/repository'
import { safeParseTrialEnvelope } from '../../cognitive/v2/trial-envelope'
import { resolveEducationProductMemberScope } from '../../organization/educationProductAccess'
import { assertDevelopmentConsents } from '../admission'
import { StudentDevelopmentError } from '../plans'
import { developmentReportSelection } from '../reports/history'
import { assertSpecialtySlot, specialtyConfigSchema, specialtyTaskFromIdentity } from './identity'
import { boundSpecialtyBank } from './materials'
import { prepareWorkReview, workTranscript } from './transcripts'
import type { WorkResponse } from './work-plans'
import { normalizeWorkRating, resolveWorkReview, workRubricV1, workRubricVersion } from './work-scoring'

const id = z.string().min(1).max(160)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const bytes = 16 * 1024
const artifact = z.union([z.object({ text: z.string().max(2000) }).strict(),
  z.object({ ideas: z.array(z.string().max(200)).min(1).max(12) }).strict()])
const range = z.object({ responseIndex: z.number().int().min(0).max(11), start: z.number().int().min(0).max(1500),
  end: z.number().int().min(1).max(1500) }).strict()
export const assignWorkReviewSchema = z.object({
  organizationId: id, attemptId: id, slotKey: z.string().min(1).max(240), itemId: id,
  raters: z.tuple([id, id, id]), deidentified: z.literal(true), redactions: z.array(range).max(24),
}).strict()
export const submitWorkRatingSchema = z.object({ artifactDigest: hash, rubricVersion: z.literal(workRubricVersion), rating: z.unknown() })
  .strict()

type ReviewRow = {
  id: string; organizationId: string; attemptId: string; epoch: number; slotKey: string; itemId: string; rawHash: string
  artifactDigest: string; artifactCipher: string; rubricVersion: string; first: string; second: string; third: string
}
type RatingRow = { position: number; actor: string; digest: string; cipher: string }
type SourceRow = { epoch: number; publicationHash: string; factsHash: string; seedEnvelope: string; bundleId: string; rawHash: string; rawCipher?: string;
  studentId: string; proctorId: string; assignmentId: string; consentId: string; episodeId: string }

function reject(code: 'WORK_REVIEW_DENIED' | 'WORK_REVIEW_CONFLICT' | 'WORK_REVIEW_INACTIVE'): never {
  const statusCode = code === 'WORK_REVIEW_DENIED' ? 403 : 409
  const message = { WORK_REVIEW_DENIED: '当前账号没有此作品的复核权限。',
    WORK_REVIEW_CONFLICT: '已有不同的冻结复核记录，或作品版本不一致。',
    WORK_REVIEW_INACTIVE: '当前作品或裁决环节不可用。' }[code]
  throw Object.assign(new Error(message), { code, statusCode })
}

async function sourceRow(tx: Prisma.TransactionClient, organizationId: string, attemptId: string, includeRaw: boolean, requireReportPopulation = false) {
  assertSupportRehearsal()
  const [row] = await tx.$queryRaw<SourceRow[]>`
    SELECT p.attempt_epoch AS epoch, p.publication_hash AS "publicationHash", p.unit_seeds_encrypted AS "seedEnvelope",
      p.composite_assessment_id AS "bundleId", f.raw_hash AS "rawHash", f.facts_hash AS "factsHash",
      CASE WHEN ${includeRaw} THEN f.raw_cipher ELSE NULL END AS "rawCipher",
      a.subject_user_id AS "studentId", a.respondent_user_id AS "proctorId", a.id AS "assignmentId", c.id AS "consentId", a.episode_id AS "episodeId"
    FROM composite_assessment_attempts p
    JOIN assessment_run_executions e ON e.runtime_binding_ref = p.id AND e.runtime_binding_kind = 'COMPOSITE'
    JOIN relational_assessment_assignments a ON a.id = e.relational_assignment_id AND a.id = p.assignment_ref AND a.episode_id = p.episode_id
    JOIN composite_attempt_finals f ON f.attempt_id = p.id AND f.attempt_epoch = p.attempt_epoch
    JOIN assessment_attempt_consents c ON c.id = p.consent_id
    WHERE p.id = ${attemptId} AND e.organization_id = ${organizationId}
      AND e.status = 'COMPLETED' AND p.status = 'COMPLETED' AND a.status = 'COMPLETED' AND a.revoked_at IS NULL
      AND a.subject_role = 'STUDENT' AND a.respondent_role = 'TEACHER' AND p.subject_user_id = a.subject_user_id
      AND p.respondent_user_id = a.respondent_user_id AND a.consent_id IN (c.id, c.prior_consent_id)
      AND c.subject_user_id = a.subject_user_id AND c.accepted_at <= statement_timestamp() AND c.revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM assessment_attempt_consents successor WHERE successor.prior_consent_id = c.id)
      AND p.publication_hash IS NOT NULL AND p.unit_seeds_encrypted IS NOT NULL
      ${requireReportPopulation ? Prisma.sql`AND ${currentRunPopulationAuthoritySql(Prisma.sql`e.id`, 'REPORT_READ', 'CAMPUS_ONLY')}` : Prisma.empty}
  `
  if (!row) return reject('WORK_REVIEW_DENIED')
  // School keeps the issuance on the assignment and freezes the accepted consent on the attempt.
  const repository = createSqlRelationalAssignmentRepository(tx)
  try {
    const assignment = await repository.findById(row.assignmentId)
    const consent = assignment && await repository.resolveAcceptedConsent(assignment)
    if (consent?.consentId !== row.consentId) return reject('WORK_REVIEW_DENIED')
    const publication = await loadCompositePublicationPlan(row.publicationHash, publicTemplatesForDatabase(tx))
    if (publication.studentDevelopment || publication.studentDevelopmentReport) {
      const { scope, plan, report } = developmentReportSelection(publication)
      if (scope.role !== 'school_proctor' || !['G_D_MATH', 'G_D_CREATIVE'].includes(scope.planKey)) return reject('WORK_REVIEW_DENIED')
      await assertDevelopmentConsents(tx, { organizationId, subjectId: row.studentId, episodeId: row.episodeId,
        purpose: plan.purpose, disclosureHash: report.identity.digest, consentVersion: report.identity.version })
    }
  } catch (cause) {
    if (cause instanceof RelationalAssessmentError || cause instanceof StudentDevelopmentError) return reject('WORK_REVIEW_DENIED')
    throw cause
  }
  return row
}

function redact(response: WorkResponse, ranges: z.infer<typeof range>[]) {
  const texts = 'text' in response ? [response.text] : response.ideas
  if (ranges.some(change => change.responseIndex >= texts.length)) return reject('WORK_REVIEW_CONFLICT')
  const redacted = texts.map((text, i) => {
    const offsets = ranges.filter(change => change.responseIndex === i).sort((a, b) => a.start - b.start)
    let next = ''
    let cursor = 0
    for (const { start, end } of offsets) {
      if (start < cursor || end <= start || end > text.length) return reject('WORK_REVIEW_CONFLICT')
      next += text.slice(cursor, start) + '〔已去标识〕'
      cursor = end
    }
    return next + text.slice(cursor)
  })
  return artifact.parse('text' in response ? { text: redacted[0] } : { ideas: redacted })
}

async function canRate(tx: Prisma.TransactionClient, organizationId: string, actorId: string) {
  const membership = await resolveEducationProductMemberScope({ actorUserId: actorId, organizationId, product: 'HUISCHOOL' }, tx)
  const teacher = await tx.user.findFirst({ where: { id: actorId, role: 'TEACHER', teacherApproved: true }, select: { id: true } })
  if (!membership || !teacher) return reject('WORK_REVIEW_DENIED')
}

export async function assignWorkReview(tx: Prisma.TransactionClient, actorId: string, input: z.infer<typeof assignWorkReviewSchema>) {
  assertSupportRehearsal()
  const scope = await resolveEducationProductMemberScope({ actorUserId: actorId, organizationId: input.organizationId, product: 'HUISCHOOL' }, tx)
  if (!scope?.productAdmin) return reject('WORK_REVIEW_DENIED')
  const source = await sourceRow(tx, input.organizationId, input.attemptId, true)
  if (!source.rawCipher || new Set(input.raters).size !== 3
    || input.raters.some(rater => [actorId, source.studentId, source.proctorId].includes(rater))) return reject('WORK_REVIEW_CONFLICT')
  for (const rater of input.raters) await canRate(tx, input.organizationId, rater)
  const publication = await loadCompositePublicationPlan(source.publicationHash, publicTemplatesForDatabase(tx))
  const slot = publication.slots.find(candidate => candidate.slotKey === input.slotKey)
  if (!slot || slot.unitType !== 'COGNITIVE' || publication.compositeId !== source.bundleId) return reject('WORK_REVIEW_CONFLICT')
  const task = specialtyTaskFromIdentity(slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion)
  const config = specialtyConfigSchema.parse(slot.sessionSnapshot.config)
  if ((task !== 'G05' && task !== 'G07') || (config.task !== 'G05' && config.task !== 'G07')) return reject('WORK_REVIEW_CONFLICT')
  assertSpecialtySlot(config, { task, configVersion: slot.sessionSnapshot.configVersion, profile: slot.profile })
  const original = decodeCompositeFinalRaw(source.rawCipher, source.rawHash)
  const unit = original.units[slot.slotKey]
  const seeds = decodeCompositeUnitSeeds(source.seedEnvelope)
  if (!unit || unit.unitType !== 'COGNITIVE' || unit.itemId !== slot.itemId || unit.trials.length !== 1
    || original.attemptId !== input.attemptId || original.attemptEpoch !== source.epoch || seeds.attemptId !== input.attemptId
    || seeds.attemptEpoch !== source.epoch || seeds.seeds[slot.slotKey] !== unit.randomSeed) return reject('WORK_REVIEW_CONFLICT')
  const envelope = safeParseTrialEnvelope(unit.trials[0])
  if (!envelope.success || envelope.data.trialIndex !== 0 || envelope.data.phase !== 'test') return reject('WORK_REVIEW_CONFLICT')
  const transcript = workTranscript.parse(envelope.data.payload)
  const reviewed = prepareWorkReview(boundSpecialtyBank(), config, unit.randomSeed, transcript).artifacts
    .find(item => item.itemId === input.itemId)
  if (!reviewed) return reject('WORK_REVIEW_INACTIVE')
  const response = redact(reviewed.response, input.redactions)
  const artifactDigest = canonicalHash({ original: reviewed.artifactDigest, response, rubricVersion: workRubricVersion })
  const reviewId = randomUUID()
  const cipher = encryptCompactField({ response, redactions: input.redactions, source: reviewed.artifactDigest }, bytes)
  const [first, second, third] = input.raters
  const [result] = await tx.$queryRaw<{ id: string; first: string; second: string; third: string }[]>`
    INSERT INTO student_development_work_reviews
      (id, organization_id, attempt_id, attempt_epoch, slot_key, item_id, raw_hash, artifact_digest, rubric_version, artifact_cipher,
      first_rater_id, second_rater_id, adjudicator_id, assigned_by_id)
    VALUES (${reviewId}, ${input.organizationId}, ${input.attemptId}, ${source.epoch}, ${input.slotKey}, ${input.itemId}, ${source.rawHash},
      ${artifactDigest}, ${workRubricVersion}, ${cipher}, ${first}, ${second}, ${third}, ${actorId})
    ON CONFLICT (attempt_id, attempt_epoch, slot_key, item_id, artifact_digest)
    DO UPDATE SET id = student_development_work_reviews.id
    RETURNING id, first_rater_id AS first, second_rater_id AS second, adjudicator_id AS third
  `
  if (!result || result.first !== first || result.second !== second || result.third !== third) return reject('WORK_REVIEW_CONFLICT')
  return { reviewId: result.id, artifactDigest }
}

async function validatedReviewDetails(tx: Prisma.TransactionClient, review: ReviewRow) {
  const record = z.object({ response: artifact, source: hash, redactions: z.array(range).max(24) }).parse(decryptCompactField(review.artifactCipher, bytes))
  if (canonicalHash({ original: record.source, response: record.response, rubricVersion: review.rubricVersion }) !== review.artifactDigest)
    return reject('WORK_REVIEW_CONFLICT')
  const rows = await tx.$queryRaw<RatingRow[]>`
    SELECT position, actor_id AS actor, rating_digest AS digest, rating_cipher AS cipher
    FROM student_development_work_ratings WHERE review_id = ${review.id}
    ORDER BY position
  `
  const ratings = new Map(rows.map(row => {
    const value = decryptCompactField(row.cipher, bytes)
    if (canonicalHash(value) !== row.digest || [review.first, review.second, review.third][row.position - 1] !== row.actor)
      return reject('WORK_REVIEW_CONFLICT')
    return [row.position, value] as const
  }))
  return { response: record.response, ratings }
}

async function reviewScope(tx: Prisma.TransactionClient, actorId: string, reviewId: string, lock: boolean) {
  assertSupportRehearsal()
  const [review] = await tx.$queryRaw<ReviewRow[]>`
    SELECT id, attempt_id AS "attemptId", attempt_epoch AS epoch, organization_id AS "organizationId",
      slot_key AS "slotKey", item_id AS "itemId", raw_hash AS "rawHash", artifact_digest AS "artifactDigest",
      artifact_cipher AS "artifactCipher", rubric_version AS "rubricVersion", first_rater_id AS first,
      second_rater_id AS second, adjudicator_id AS third
    FROM student_development_work_reviews
    WHERE id = ${reviewId} AND ${actorId} IN (first_rater_id, second_rater_id, adjudicator_id)
    ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}
  `
  if (!review) return reject('WORK_REVIEW_DENIED')
  await canRate(tx, review.organizationId, actorId)
  const source = await sourceRow(tx, review.organizationId, review.attemptId, false)
  if (source.rawHash !== review.rawHash || source.epoch !== review.epoch || review.rubricVersion !== workRubricVersion)
    return reject('WORK_REVIEW_CONFLICT')
  const bank = boundSpecialtyBank()
  const item = [...bank.G05, ...bank.G07].find(row => row.id === review.itemId)
  if (!item) return reject('WORK_REVIEW_INACTIVE')
  const { response, ratings } = await validatedReviewDetails(tx, review)
  const position = review.first === actorId ? 1 : review.second === actorId ? 2 : 3
  const disagreement = ratings.has(1) && ratings.has(2)
    ? resolveWorkReview(item.stage, response, ratings.get(1), ratings.get(2)).disputed : []
  if (position === 3 && !disagreement.length) return reject('WORK_REVIEW_INACTIVE')
  return { review, item, position, response, ratings, disagreement }
}

export async function listWorkReviews(tx: Prisma.TransactionClient, actorId: string, organizationId: string) {
  assertSupportRehearsal()
  await canRate(tx, organizationId, actorId)
  const rows = await tx.$queryRaw<Array<{ id: string; attemptId: string; task: string; submitted: boolean }>>`
    SELECT r.id, r.attempt_id AS "attemptId", split_part(r.item_id, '-', 1) AS task,
      EXISTS (SELECT 1 FROM student_development_work_ratings v WHERE v.review_id = r.id AND v.actor_id = ${actorId}) AS submitted
    FROM student_development_work_reviews r
    WHERE r.organization_id = ${organizationId} AND ${actorId} IN (r.first_rater_id, r.second_rater_id, r.adjudicator_id)
    ORDER BY r.created_at DESC, r.id
    LIMIT 50
  `
  const visible = new Set<string>()
  for (const attemptId of new Set(rows.map(row => row.attemptId))) {
    try {
      await sourceRow(tx, organizationId, attemptId, false)
      visible.add(attemptId)
    } catch (cause) {
      if (!(cause instanceof Error && 'code' in cause && cause.code === 'WORK_REVIEW_DENIED')) throw cause
    }
  }
  return rows.filter(row => visible.has(row.attemptId)).map(({ id, task, submitted }) => ({ id, task, submitted }))
}
const creativeRubric = {
  DIVERGE: ['非空、符合限制、安全可行且非常规用途。语义重复只保留最早有效项。',
    '每条有效想法归入一类。选择其他时说明。',
    '新意：0 常见替代或重复；1 较少见或有组合；2 有明确不同原理且可行。'],
  REVISE: ['问题 0 无 / 1 笼统 / 2 具体约束', '适配 0 不适配 / 1 部分 / 2 满足目标与限制',
    '改进 0 重复通知 / 1 部分改进 / 2 改变具体机制', '测试 0 无 / 1 泛泛试用 / 2 可观察指标和步骤'],
  DESIGN: ['多样性 0 无或同法 / 1 差异有限 / 2 原理不同', '约束 0 违反 / 1 部分 / 2 满足明确约束',
    '推理 0 无 / 1 单一理由 / 2 根据约束取舍', '测试 0 无 / 1 笼统 / 2 可操作且可观测'],
} as const

export async function readWorkReview(tx: Prisma.TransactionClient, actorId: string, reviewId: string) {
  const { review, position, item, response, ratings, disagreement } = await reviewScope(tx, actorId, reviewId, false)
  return { id: review.id, artifactDigest: review.artifactDigest, rubricVersion: review.rubricVersion,
    task: item.task, stage: item.stage, stem: item.stem, response, submitted: ratings.has(position),
    rubric: item.task === 'G05' ? item.key.rubric : creativeRubric[item.stage],
    ...(position === 3 ? { disputed: disagreement } : {}),
  }
}

export async function submitWorkRating(tx: Prisma.TransactionClient, actorId: string, reviewId: string,
  input: z.infer<typeof submitWorkRatingSchema>,
) {
  const { review, position, item, response, ratings } = await reviewScope(tx, actorId, reviewId, true)
  if (review.artifactDigest !== input.artifactDigest || review.rubricVersion !== input.rubricVersion) return reject('WORK_REVIEW_CONFLICT')
  normalizeWorkRating(item.stage, response, input.rating)
  const digest = canonicalHash(input.rating)
  if (ratings.has(position)) {
    if (canonicalHash(ratings.get(position)) !== digest) return reject('WORK_REVIEW_CONFLICT')
    return { accepted: true, replayed: true }
  }
  if (position === 3) resolveWorkReview(item.stage, response, ratings.get(1), ratings.get(2), input.rating)
  const cipher = encryptCompactField(input.rating, bytes)
  await tx.$executeRaw`
    INSERT INTO student_development_work_ratings (review_id, position, actor_id, rating_digest, rating_cipher)
    VALUES (${reviewId}, ${position}, ${actorId}, ${digest}, ${cipher})
  `
  return { accepted: true, replayed: false }
}

/** The work remains under the same immutable FINAL. Read only the completed
 * review facts and explicit unresolved state for later report projections. */
export async function readWorkReviewOutcome(tx: Prisma.TransactionClient, principal: ReportingPrincipal, scope: {
  organizationId: string; attemptId: string; slotKey: string
}) {
  const source = await sourceRow(tx, scope.organizationId, scope.attemptId, false, true)
  try {
    await assertProtectedFeedbackManagerAccess({ tx, principal, organizationId: scope.organizationId, subjectUserId: source.studentId })
  } catch (cause) {
    if (cause instanceof ReportingError) return reject('WORK_REVIEW_DENIED')
    throw cause
  }
  return workReviewOutcome(tx, scope, source, workRubricV1)
}

/** Report callers already hold current disclosure authority for the specific FINAL. */
export async function readFinalWorkReviewOutcome(tx: Prisma.TransactionClient, binding: {
  organizationId: string; attemptId: string; attemptEpoch: number; publicationHash: string; factsHash: string; slotKey: string; scoringVersion: string
}) {
  const source = await sourceRow(tx, binding.organizationId, binding.attemptId, false)
  if (binding.scoringVersion !== workRubricV1.scoringVersion || source.epoch !== binding.attemptEpoch || source.publicationHash !== binding.publicationHash || source.factsHash !== binding.factsHash)
    return reject('WORK_REVIEW_CONFLICT')
  return workReviewOutcome(tx, binding, source, workRubricV1)
}

async function workReviewOutcome(tx: Prisma.TransactionClient, scope: {
  organizationId: string; attemptId: string; slotKey: string
}, source: Pick<SourceRow, 'epoch' | 'rawHash'>, rubric: typeof workRubricV1) {
  const reviews = await tx.$queryRaw<ReviewRow[]>`
    SELECT DISTINCT ON (item_id) id, attempt_id AS "attemptId", attempt_epoch AS epoch, organization_id AS "organizationId",
      slot_key AS "slotKey", item_id AS "itemId", raw_hash AS "rawHash", artifact_digest AS "artifactDigest",
      artifact_cipher AS "artifactCipher", rubric_version AS "rubricVersion",
      first_rater_id AS first, second_rater_id AS second, adjudicator_id AS third
    FROM student_development_work_reviews
    WHERE organization_id = ${scope.organizationId} AND attempt_id = ${scope.attemptId} AND attempt_epoch = ${source.epoch}
      AND raw_hash = ${source.rawHash} AND slot_key = ${scope.slotKey} AND rubric_version = ${rubric.version}
    ORDER BY item_id, created_at DESC, id DESC
    LIMIT 10
  `
  if (reviews.length > 9) return reject('WORK_REVIEW_CONFLICT')
  const items = await Promise.all(reviews.map(async review => {
    const { response, ratings } = await validatedReviewDetails(tx, review)
    const stage = rubric.stage(review.itemId)
    const adjudication = ratings.has(1) && ratings.has(2)
      ? rubric.resolve(stage, response, ratings.get(1), ratings.get(2), ratings.get(3))
      : { status: 'PENDING_REVIEW' as const, resolved: null }
    return { itemId: review.itemId, stage, artifactDigest: review.artifactDigest,
      status: adjudication.status, resolved: adjudication.resolved }
  }))
  return { rubricVersion: rubric.version, items, summary: rubric.summarize(items) }
}
