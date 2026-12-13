import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import { encryptCompactField } from '../../assessment-runtime/compact-field-codec'
import { assertDevelopmentProfessionalDetail } from '../admission'
import { assertCaseConsents, assertSupportOfficer, assertSupportRehearsal, readSupportCase, stopSupport,
  type AuthorizedSupportCase } from './admission.service'
import { assertSupportTransition, supportDeadlines, type SupportTransition } from './policy'

type Tx = Prisma.TransactionClient
const id = z.string().min(1).max(160)
export const contactRequestSchema = z.object({
  attemptId: id, requestId: id.refine(value => !value.startsWith('backup-due:')), contactPreference: z.literal('希望学校心理老师联系我'),
}).strict()
export const contactWithdrawalSchema = contactRequestSchema.pick({ attemptId: true, requestId: true })
export const supportScopeSchema = z.object({ organizationId: id }).strict()
const bytes = 4 * 1024
const failure = (code: 'SUPPORT_CONFLICT' | 'SUPPORT_NOT_DELIVERED'): never => {
  throw Object.assign(new Error(code === 'SUPPORT_CONFLICT' ? '联系请求状态已经变化。' : '联系请求尚未送达。'), { code, statusCode: 409 })
}

async function activeStudentAttempt(tx: Tx, actorId: string, attemptId: string) {
  const attempt = await tx.compositeAssessmentAttempt.findUnique({ where: { id: attemptId }, select: {
    userId: true, subjectUserId: true, respondentUserId: true, episodeId: true, publicationHash: true, status: true,
  } })
  if (!attempt?.episodeId || attempt.userId !== actorId || attempt.subjectUserId !== actorId || attempt.respondentUserId !== actorId
    || (attempt.status !== 'IN_PROGRESS' && attempt.status !== 'COMPLETED')) return stopSupport('REPORT_RESTRICTED')
  const current = await readSupportCase(tx, attempt.episodeId, true)
  if (current.subjectId !== actorId || current.publicationHash !== attempt.publicationHash || current.planKey !== 'H_A')
    return stopSupport('REPORT_RESTRICTED')
  return current
}

async function eventHash(tx: Tx, episodeId: string, requestId: string) {
  const [event] = await tx.$queryRaw<{ hash: string }[]>`
    SELECT command_hash AS hash FROM student_development_support_events
    WHERE episode_id = ${episodeId} AND request_id = ${requestId}
  `
  return event?.hash
}

async function addEvent(tx: Tx, scope: { episodeId: string; actorId: string; requestId: string; kind: string; revision: number;
  commandHash: string; at: Date; details?: unknown }) {
  await tx.$executeRaw`
    INSERT INTO student_development_support_events
      (episode_id, request_id, actor_id, event_kind, revision, command_hash, occurred_at, data_cipher)
    VALUES (${scope.episodeId}, ${scope.requestId}, ${scope.actorId}, ${scope.kind}, ${scope.revision},
      ${scope.commandHash}, ${scope.at}, ${scope.details ? encryptCompactField(scope.details, bytes) : null})
  `
}

const studentReceipt = (row: AuthorizedSupportCase) => ({
  delivered: row.status !== null, contactChannel: row.policy.contactChannel, emergencyChannel: row.policy.emergencyChannel,
  withdrawalRequested: row.withdrawalRequested,
  canWithdraw: row.status !== null && row.status !== 'CLOSED' && row.status !== 'TRANSFERRED' && !row.withdrawalRequested,
})

export async function readStudentContactReceipt(tx: Tx, actorId: string, attemptId: string, now = new Date()) {
  assertSupportRehearsal()
  const row = await activeStudentAttempt(tx, actorId, attemptId)
  await assertCaseConsents(tx, row, now)
  return studentReceipt(row)
}

export async function sendStudentContact(tx: Tx, actorId: string, input: z.infer<typeof contactRequestSchema>, now = new Date()) {
  assertSupportRehearsal()
  const row = await activeStudentAttempt(tx, actorId, input.attemptId)
  await assertCaseConsents(tx, row, now)
  const commandHash = canonicalHash({ actorId, episodeId: row.episodeId, contactPreference: input.contactPreference })
  const previous = await eventHash(tx, row.episodeId, input.requestId)
  if (previous && previous !== commandHash) return failure('SUPPORT_CONFLICT')
  if (row.status) return { ...studentReceipt(row), replayed: true }
  await assertSupportOfficer(tx, row.organizationId, row.ownerId)
  await assertSupportOfficer(tx, row.organizationId, row.backupId)
  const { ackDueAt, contactDueAt } = supportDeadlines(row.policy, now)
  const changed = await tx.$executeRaw`
    UPDATE student_development_support_cases SET delivery_state = 'OPEN', revision = 1,
      opened_at = ${now}, ack_due_at = ${ackDueAt}, contact_due_at = ${contactDueAt}
    WHERE episode_id = ${row.episodeId} AND delivery_state IS NULL
  `
  if (changed !== 1) return failure('SUPPORT_NOT_DELIVERED')
  await addEvent(tx, { episodeId: row.episodeId, actorId, requestId: input.requestId, kind: 'OPEN', revision: 1, commandHash, at: now })
  return { ...studentReceipt({ ...row, status: 'OPEN' }), replayed: false }
}

export async function requestContactWithdrawal(tx: Tx, actorId: string, input: z.infer<typeof contactWithdrawalSchema>, now = new Date()) {
  assertSupportRehearsal()
  const row = await activeStudentAttempt(tx, actorId, input.attemptId)
  await assertCaseConsents(tx, row, now)
  const commandHash = canonicalHash({ actorId, episodeId: row.episodeId, action: 'withdraw-contact' })
  const previous = await eventHash(tx, row.episodeId, input.requestId)
  if (previous && previous !== commandHash) return failure('SUPPORT_CONFLICT')
  if (row.withdrawalRequested) return studentReceipt(row)
  if (!studentReceipt(row).canWithdraw) return failure('SUPPORT_CONFLICT')
  const revision = row.revision + 1
  await tx.$executeRaw`
    UPDATE student_development_support_cases SET revision = ${revision}, withdrawal_requested_at = GREATEST(${now}, opened_at)
    WHERE episode_id = ${row.episodeId}
  `
  await addEvent(tx, { episodeId: row.episodeId, actorId, requestId: input.requestId, kind: 'WITHDRAWAL_REQUESTED', revision, commandHash, at: now })
  return studentReceipt({ ...row, revision, withdrawalRequested: true })
}

async function currentOfficer(tx: Tx, actorId: string, organizationId: string, row: AuthorizedSupportCase, now: Date) {
  if (row.organizationId !== organizationId || ![row.ownerId, row.backupId].includes(actorId))
    return stopSupport('REPORT_RESTRICTED')
  if (actorId === row.backupId && !row.backupDueAt) return stopSupport('REPORT_RESTRICTED')
  // The service is reached through the existing School MFA middleware. The
  // proof and immutable case binding are both required at this call site.
  await assertDevelopmentProfessionalDetail(tx, { organizationId, episodeId: row.episodeId,
    subjectId: row.subjectId, actorId, authorizedCaseOwnerId: actorId, mfaVerified: true })
  await assertCaseConsents(tx, row, now)
}

export const professionalFollowupSchema = z.object({ organizationId: id, episodeId: id,
  requestId: id.refine(value => !value.startsWith('backup-due:')) }).strict()

export async function openProfessionalFollowup(tx: Tx, actorId: string, input: z.infer<typeof professionalFollowupSchema>, now = new Date()) {
  assertSupportRehearsal()
  const row = await readSupportCase(tx, input.episodeId, true)
  if (row.ownerId !== actorId || row.planKey !== 'H_C_REVIEW' || !row.authority.professionalReason)
    return stopSupport('REPORT_RESTRICTED')
  await currentOfficer(tx, actorId, input.organizationId, row, now)
  const { ackDueAt, contactDueAt } = supportDeadlines(row.policy, now)
  const commandHash = canonicalHash({ actorId, ...input, action: 'professional-followup' })
  const existing = await eventHash(tx, row.episodeId, input.requestId)
  if (existing && existing !== commandHash) return failure('SUPPORT_CONFLICT')
  if (row.status) return { status: row.status, revision: row.revision, replayed: true }
  const changed = await tx.$executeRaw`
    UPDATE student_development_support_cases SET delivery_state = 'OPEN', revision = 1,
      opened_at = ${now}, ack_due_at = ${ackDueAt}, contact_due_at = ${contactDueAt}
    WHERE episode_id = ${row.episodeId} AND delivery_state IS NULL
  `
  if (changed !== 1) return failure('SUPPORT_CONFLICT')
  await addEvent(tx, { episodeId: row.episodeId, actorId, requestId: input.requestId, kind: 'OPEN', revision: 1,
    commandHash, at: now, details: { purpose: 'INDIVIDUAL_SUPPORT' } })
  return { status: 'OPEN' as const, revision: 1, replayed: false }
}

const reviewQueueLimit = 50
type ReviewQueueCursor = { episodeId: string; openedAt: string }

async function* reviewQueueCandidates(tx: Tx, actorId: string, organizationId: string, now: Date) {
  let cursor: ReviewQueueCursor | undefined
  for (;;) {
    const candidates: ReviewQueueCursor[] = await tx.$queryRaw<ReviewQueueCursor[]>`
      SELECT episode_id AS "episodeId", opened_at::text AS "openedAt"
      FROM student_development_support_cases
      WHERE organization_id = ${organizationId}
        AND delivery_state IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS')
        AND (owner_id = ${actorId} OR (backup_id = ${actorId} AND (backup_due_at IS NOT NULL
          OR (delivery_state = 'OPEN' AND ack_due_at <= ${now})
          OR (delivery_state = 'ACKNOWLEDGED' AND contact_due_at <= ${now}))))
        ${cursor ? Prisma.sql`AND (opened_at, episode_id) > (${cursor.openedAt}::timestamptz, ${cursor.episodeId})` : Prisma.empty}
      ORDER BY opened_at, episode_id
      LIMIT ${reviewQueueLimit}
    `
    for (const candidate of candidates) yield candidate.episodeId
    if (candidates.length < reviewQueueLimit) return
    cursor = candidates.at(-1)
  }
}

export async function refreshReviewQueue(tx: Tx, actorId: string, organizationId: string, now = new Date()) {
  assertSupportRehearsal()
  await assertSupportOfficer(tx, organizationId, actorId)
  const result = []
  // A case with withdrawn consent remains stored for audit. Count only the
  // cases this officer can currently read toward the returned page.
  for await (const episodeId of reviewQueueCandidates(tx, actorId, organizationId, now)) {
    const row = await readSupportCase(tx, episodeId, true)
    if (!row.status || row.status === 'CLOSED' || row.status === 'TRANSFERRED') continue
    const deadline = row.status === 'OPEN' ? row.ackDueAt : row.status === 'ACKNOWLEDGED' ? row.contactDueAt : null
    const escalate = !row.backupDueAt && deadline && deadline <= now
    if (row.backupId === actorId && !row.backupDueAt && !escalate) continue
    try {
      await currentOfficer(tx, actorId, organizationId, escalate ? { ...row, backupDueAt: now } : row, now)
    } catch (cause) {
      if (cause instanceof Error && ['CONSENT_MISSING', 'REPORT_RESTRICTED'].includes(cause.message)) continue
      throw cause
    }
    if (escalate) {
      await tx.$executeRaw`UPDATE student_development_support_cases SET backup_due_at = ${now} WHERE episode_id = ${row.episodeId}`
      const requestId = 'backup-due:' + row.episodeId
      await addEvent(tx, { episodeId: row.episodeId, actorId, requestId, kind: 'BACKUP_DUE', revision: row.revision,
        commandHash: canonicalHash({ requestId, revision: row.revision, deadline: deadline.toISOString() }), at: now })
    }
    result.push({ episodeId: row.episodeId, status: row.status, revision: row.revision,
      ackDueAt: row.ackDueAt?.toISOString() ?? null, contactDueAt: row.contactDueAt?.toISOString() ?? null,
      backupNotified: Boolean(escalate || row.backupDueAt), professionalFollowup: row.planKey !== 'H_A',
      withdrawalRequested: row.withdrawalRequested })
    if (result.length === reviewQueueLimit) break
  }
  return result
}

export async function transitionSupportCase(tx: Tx, actorId: string, scope: { organizationId: string; episodeId: string },
  input: SupportTransition, now = new Date(),
) {
  assertSupportRehearsal()
  if (input.requestId.startsWith('backup-due:')) return failure('SUPPORT_CONFLICT')
  const row = await readSupportCase(tx, scope.episodeId, true)
  await currentOfficer(tx, actorId, scope.organizationId, row, now)
  const commandHash = canonicalHash({ actorId, ...scope, input })
  const existing = await eventHash(tx, row.episodeId, input.requestId)
  if (existing) {
    if (existing !== commandHash) return failure('SUPPORT_CONFLICT')
    return { status: row.status, revision: row.revision, replayed: true }
  }
  if (!row.status || row.revision !== input.expectedRevision) return failure('SUPPORT_CONFLICT')
  assertSupportTransition(row.status, input, row.withdrawalRequested)
  const revision = row.revision + 1
  await tx.$executeRaw`
    UPDATE student_development_support_cases SET delivery_state = ${input.status}, revision = ${revision}
    WHERE episode_id = ${row.episodeId}
  `
  await addEvent(tx, { episodeId: row.episodeId, actorId, requestId: input.requestId, kind: input.status, revision, commandHash, at: now,
    details: input.confirmation ? { confirmation: input.confirmation, handoffRef: input.handoffRef ?? null } : undefined })
  return { status: input.status, revision, replayed: false }
}
