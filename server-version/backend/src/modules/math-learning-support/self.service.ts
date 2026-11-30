import { randomUUID } from 'node:crypto'
import type { MathSupportSelfRun, Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { ACTIVE_COURSE_STUDENT_STATUSES, trainingCourseScope } from '../../utils/courseAccess'
import { createAttemptConsent } from '../assessment-identity/identity'
import { canonicalHash } from '../assessment-runtime/canonical'
import { loadCompositePublicationPlan } from '../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../assessment-runtime/public-templates'
import { startCompositeWholeV2Attempt, type AuthorizedWholeV2Attempt } from '../composite/whole-v2.routes'
import { readMathSupportActionCard } from './action-materials'
import { buildPrivateAdultReport } from './adult-report'
import { bandSchema, mathSupportManifestHash } from './catalog'
import { MathSupportEpisodeError } from './episode.service'
import type { MathSupportMaterialBinding } from './material-bindings'
import { readMathSupportPrivateReport } from './report-payload'
import { persistMathSupportRolePublication, prepareMathSupportSelfPublication } from './role-publication'

const guid = z.string().guid()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const realms = z.enum(['TEACHER', 'TRAINING'])
export type MathSupportSelfRealm = z.output<typeof realms>
const admission = z.object({
  grantId: guid, realm: realms, respondentId: guid, courseId: guid.optional(), band: bandSchema,
  manifestHash: digest, expiresAt: z.iso.datetime(), retentionDays: z.number().int().min(1).max(3650),
  retentionNotice: z.string().trim().min(1).max(500),
}).strict().refine(grant => (grant.realm === 'TRAINING') === Boolean(grant.courseId))
export const mathSupportSelfStartSchema = z.object({ grantId: guid, disclosureHash: digest, accepted: z.literal(true) }).strict()
type Grant = z.output<typeof admission>
type Actor = Pick<AuthenticatedPrincipal, 'userId' | 'role' | 'accountDomain' | 'platformRole'>
type Db = Prisma.TransactionClient
type Scope = { realm: MathSupportSelfRealm; actor: Actor }
type Snapshot = { schemaVersion: 1; bindings: MathSupportMaterialBinding[]; grant: Grant; disclosureHash: string }
const consentVersion = 'math-support-teacher-self-v1'
const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_SELF_TASK_UNAVAILABLE')
const stale = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_SELF_TASK_CHANGED')

function grantsFor({ actor, realm }: Scope) {
  if (!['LEGACY', 'TRAINING'].includes(actor.accountDomain ?? '') || (realm === 'TEACHER' && actor.role !== 'TEACHER'))
    throw unavailable()
  try {
    const grants = z.array(admission).max(1000).parse(JSON.parse(process.env.MATH_SUPPORT_SELF_PILOT_GRANTS ?? '[]'))
    if (new Set(grants.map(grant => grant.grantId)).size !== grants.length) throw stale()
    return grants.filter(grant => grant.realm === realm && grant.respondentId === actor.userId
      && grant.manifestHash === mathSupportManifestHash && Date.parse(grant.expiresAt) > Date.now())
  } catch {
    throw stale()
  }
}

async function currentScope(db: Db, { realm, actor }: Scope, grant: Grant) {
  const account = await db.user.findFirst({ where: {
    id: actor.userId, accountDomain: actor.accountDomain, role: actor.role, isActive: true, isFrozen: false,
    mustChangePassword: false, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
  }, select: { id: true } })
  if (!account) throw unavailable()
  if (realm !== 'TRAINING') return null
  const course = await db.course.findFirst({ where: {
    id: grant.courseId, ...trainingCourseScope, isLibrary: false, status: { in: ['PUBLISHED', 'COMPLETED'] },
    OR: [{ creatorId: actor.userId }, { students: { some: { studentId: actor.userId, status: { in: [...ACTIVE_COURSE_STUDENT_STATUSES] } } } }],
  }, select: { id: true, title: true, status: true, endedAt: true } })
  if (!course) throw unavailable()
  return course
}

function notice(grant: Grant) {
  const disclosure = {
    title: '我的数学教学支持自评',
    detail: '按本人在所选年段的教学或支持经历填写。请使用自己的经历和判断。',
    sourceAccess: '本人的作答反馈由本人查阅。',
    retentionDays: grant.retentionDays, retentionNotice: grant.retentionNotice,
  }
  const disclosureHash = canonicalHash({ consentVersion, grant: canonicalHash(grant), disclosure })
  return { ...disclosure, disclosureHash, purpose: 'math-support:teacher-self:' + grant.grantId,
    visibilityScope: 'math-support:' + grant.realm + ':' + disclosureHash }
}

function checkedSnapshot(row: MathSupportSelfRun, grant: Grant) {
  const snapshot = row.snapshot as Snapshot
  if (row.grantHash !== canonicalHash(grant) || row.courseId !== (grant.courseId ?? null)
    || row.band !== grant.band || row.realm !== grant.realm || row.respondentId !== grant.respondentId
    || snapshot.schemaVersion !== 1 || snapshot.disclosureHash !== notice(grant).disclosureHash
    || canonicalHash(snapshot.grant) !== row.grantHash || canonicalHash(snapshot) !== row.snapshotHash) throw unavailable()
  return snapshot
}

export async function listOwnMathSupportSelf(scope: Scope) {
  const options = []
  for (const grant of grantsFor(scope)) {
    let course
    try {
      course = await currentScope(prisma, scope, grant)
    } catch (error) {
      if (error instanceof MathSupportEpisodeError && error.statusCode === 404) continue
      throw error
    }
    const prior = await prisma.mathSupportSelfRun.findUnique({ where: { realm_respondentId_grantId: {
      realm: scope.realm, respondentId: scope.actor.userId, grantId: grant.grantId,
    } } })
    if (prior) {
      try {
        await authorizeRun(prisma, scope, prior)
      } catch (error) {
        if (error instanceof MathSupportEpisodeError && error.statusCode === 404) continue
        throw error
      }
    }
    const cutoff = prior ? prior.createdAt.getTime() + grant.retentionDays * 86_400_000 : Date.parse(grant.expiresAt)
    if (cutoff <= Date.now()) continue
    options.push({ grantId: grant.grantId, band: grant.band, courseTitle: course?.title, notice: notice(grant),
      status: prior?.status ?? 'INVITED', runId: prior?.id, attemptId: prior?.attemptId, canStart: !course || course.status === 'PUBLISHED' && !course.endedAt })
  }
  return { options }
}

export async function startMathSupportSelf(scope: Scope, input: z.output<typeof mathSupportSelfStartSchema>, commandKey: string) {
  const grant = grantsFor(scope).find(grant => grant.grantId === input.grantId)
  if (!grant) throw unavailable()
  const terms = notice(grant)
  if (terms.disclosureHash !== input.disclosureHash) throw stale()
  return prisma.$transaction(async tx => {
    const lockIdentity = ['math-support:self', scope.realm, scope.actor.userId].join(':')
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockIdentity}, 0))::text`
    const course = await currentScope(tx, scope, grant)
    const request = await tx.mathSupportSelfRun.findUnique({ where: { realm_respondentId_commandKey: {
      realm: scope.realm, respondentId: scope.actor.userId, commandKey,
    } } })
    if (request && request.grantId !== grant.grantId) throw stale()
    const existing = request ?? await tx.mathSupportSelfRun.findUnique({ where: { realm_respondentId_grantId: {
      realm: scope.realm, respondentId: scope.actor.userId, grantId: grant.grantId,
    } } })
    if (existing) {
      await authorizeRun(tx, scope, existing)
      return { runId: existing.id, attemptId: existing.attemptId, publicationHash: existing.publicationHash }
    }
    if (course && (course.status !== 'PUBLISHED' || course.endedAt)) throw unavailable()
    const createdAt = new Date()
    const id = randomUUID()
    const { plan, bindings } = prepareMathSupportSelfPublication(grant.band, createdAt)
    const publicationHash = await persistMathSupportRolePublication(tx, { plan, scopeId: id, creatorId: scope.actor.userId })
    const userId = scope.actor.userId
    const receipt = createAttemptConsent({ consentVersion, subjectUserId: userId, respondentUserId: userId,
      respondentType: 'SELF', purpose: terms.purpose, visibilityScope: terms.visibilityScope })
    await tx.assessmentAttemptConsent.create({ data: {
      id: receipt.consentId, subjectUserId: userId, respondentUserId: userId, respondentType: 'SELF',
      consentVersion, consentHash: receipt.consentHash, purpose: terms.purpose, visibilityScope: terms.visibilityScope,
      acceptedAt: new Date(receipt.acceptedAt!),
    } })
    const attempt = await startCompositeWholeV2Attempt(tx, { id: randomUUID(), compositeAssessmentId: plan.compositeId, plan,
      participantKey: 'math-support:self:' + id, attemptNo: 1, userId, subjectUserId: userId, respondentUserId: userId,
      respondentType: 'SELF', consentId: receipt.consentId, receiptOnly: true })
    const snapshot: Snapshot = { schemaVersion: 1, bindings, grant, disclosureHash: terms.disclosureHash }
    await tx.mathSupportSelfRun.create({ data: {
      id, realm: scope.realm, respondentId: userId, courseId: grant.courseId, band: grant.band, grantId: grant.grantId, commandKey,
      snapshot: snapshot as Prisma.InputJsonValue, snapshotHash: canonicalHash(snapshot), grantHash: canonicalHash(grant),
      publicationHash, compositeId: plan.compositeId, attemptId: attempt.attemptId, createdAt,
    } })
    return { runId: id, attemptId: attempt.attemptId, publicationHash }
  }, { timeout: 15_000 })
}

async function authorizeRun(db: Db, scope: Scope, row: MathSupportSelfRun, lock = false) {
  if (row.realm !== scope.realm || row.respondentId !== scope.actor.userId) throw unavailable()
  const grant = grantsFor(scope).find(grant => grant.grantId === row.grantId)
  if (!grant) throw unavailable()
  const course = await currentScope(db, scope, grant)
  const snapshot = checkedSnapshot(row, grant)
  const expiresAt = new Date(Math.min(row.createdAt.getTime() + grant.retentionDays * 86_400_000, Date.parse(grant.expiresAt)))
  if (expiresAt <= new Date() || (row.status === 'STARTED' && course && (course.status !== 'PUBLISHED' || course.endedAt)))
    throw unavailable()
  const attempt = await db.compositeAssessmentAttempt.findUnique({ where: { id: row.attemptId } })
  if (!attempt?.consentId || attempt.userId !== row.respondentId || attempt.subjectUserId !== row.respondentId
    || attempt.respondentUserId !== row.respondentId || attempt.compositeAssessmentId !== row.compositeId
    || attempt.publicationHash !== row.publicationHash || (row.status === 'FINAL'
      ? attempt.status !== 'COMPLETED' || row.sourceFinalEpoch !== attempt.attemptEpoch || !row.sourceHash
      : attempt.status !== 'IN_PROGRESS')) throw unavailable()
  const terms = notice(grant)
  if (lock) await db.$queryRaw`SELECT id FROM assessment_attempt_consents WHERE id = ${attempt.consentId} FOR SHARE`
  const consent = await db.assessmentAttemptConsent.findFirst({ where: { id: attempt.consentId, consentVersion,
    subjectUserId: row.respondentId, respondentUserId: row.respondentId, respondentType: 'SELF',
    purpose: terms.purpose, visibilityScope: terms.visibilityScope, acceptedAt: { lte: new Date() },
    revokedAt: null, supersedingConsent: null, OR: [{ priorConsentId: null }, { priorConsent: { revokedAt: null } }],
  }, select: { id: true } })
  if (!consent) throw unavailable()
  return { attempt, snapshot, expiresAt }
}

export async function authorizeMathSupportSelfAttempt(scope: Scope, attemptId: string): Promise<AuthorizedWholeV2Attempt> {
  const row = await prisma.mathSupportSelfRun.findUnique({ where: { attemptId } })
  if (!row) throw unavailable()
  const { attempt, snapshot, expiresAt } = await authorizeRun(prisma, scope, row)
  const plan = await loadCompositePublicationPlan(row.publicationHash)
  if (plan.compositeId !== row.compositeId) throw stale()
  return {
    plan, audience: 'authenticated', mathSupportScoped: true, timingEnabled: false,
    attempt: {
      id: attemptId, userId: row.respondentId, subjectUserId: row.respondentId, compositeAssessmentId: row.compositeId,
      attemptEpoch: attempt.attemptEpoch, status: attempt.status, receiptOnly: true, startedAt: attempt.startedAt,
      publicationHash: plan.publicationHash, unitSeedsEncrypted: attempt.unitSeedsEncrypted,
    },
    persistencePolicy: { draftCheckpointEnabled: true, draftTtlHours: null, localCognitiveEnabled: false, localCognitiveTtlHours: null },
    checkpointExpiresAt: () => expiresAt,
    verifyAuthorityInTx: async db => {
      const tx = db as Db
      await tx.$queryRaw`SELECT id FROM math_support_self_runs WHERE id = ${row.id} FOR UPDATE`
      const live = await tx.mathSupportSelfRun.findUnique({ where: { id: row.id } })
      if (!live || live.snapshotHash !== row.snapshotHash) throw stale()
      await authorizeRun(tx, scope, live, true)
    },
    buildPrivateDeliveryFeedback: (facts, factsHash) => buildPrivateAdultReport({
      targetId: row.id, assignmentId: row.id, ownSelfRun: true, role: 'TEACHER_CLASS', bindings: snapshot.bindings, plan, facts, factsHash,
    }),
    recordDeliveryFinalInTx: async (db, reference) => {
      const changed = await db.$executeRaw`
        UPDATE math_support_self_runs
        SET status = 'FINAL', source_final_epoch = ${reference.attemptEpoch}, source_hash = ${reference.factsHash}
        WHERE id = ${row.id} AND status = 'STARTED' AND attempt_id = ${reference.attemptId}
          AND publication_hash = ${reference.publicationHash}
      `
      if (changed !== 1) throw stale()
    },
  }
}

export async function readMathSupportSelfReport(scope: Scope, id: string) {
  const row = await prisma.mathSupportSelfRun.findUnique({ where: { id } })
  if (!row) throw unavailable()
  await authorizeRun(prisma, scope, row)
  if (row.status !== 'FINAL' || !row.sourceFinalEpoch) return { status: 'PENDING' as const }
  const final = await prisma.compositeAttemptFinal.findUnique({ where: { attemptId_attemptEpoch: { attemptId: row.attemptId,
    attemptEpoch: row.sourceFinalEpoch } }, select: { feedbackCipher: true, factsHash: true, completedAt: true } })
  if (!final || final.factsHash !== row.sourceHash) throw unavailable()
  const result = readMathSupportPrivateReport({ target: { selfRunId: id }, assignmentId: id, audience: 'TEACHER_SELF', final })
  return result.status === 'READY' ? { ...result, actionCards: result.report.primaryActionIds
    .map(key => readMathSupportActionCard(key, bandSchema.parse(row.band))).filter(card => card.ownerRoles.includes('TEACHER')),
  } : result
}

export const mathSupportTrainerDecisionSchema = z.object({
  disclosureHash: digest, allowed: z.boolean(), revision: z.number().int().nonnegative(),
}).strict()
type TrainerDecision = z.output<typeof mathSupportTrainerDecisionSchema>

const trainerText = '分享这份已提交的本人自评报告和教学建议。培训师可在当前课程中查阅记录，分享可随时撤回。'

async function trainerSharingScope(db: Db, scope: Scope, run: MathSupportSelfRun) {
  if (scope.realm !== 'TRAINING' || run.status !== 'FINAL' || !run.courseId) throw unavailable()
  await authorizeRun(db, scope, run)
  const course = await db.course.findFirst({ where: { id: run.courseId, ...trainingCourseScope,
    creator: { ...trainingCourseScope.creator, role: 'TEACHER', isActive: true, isFrozen: false, mustChangePassword: false,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
  }, select: { id: true, title: true, creatorId: true, creator: { select: { username: true, nickname: true } } } })
  if (!course || course.creatorId === run.respondentId) throw unavailable()
  const disclosureHash = canonicalHash({ version: 'math-support-training-share-v1',
    runId: run.id, grantHash: run.grantHash, source: run.sourceHash, courseId: course.id, trainerId: course.creatorId, text: trainerText })
  const latest = await db.mathSupportTrainerDecision.findFirst({ where: { runId: run.id }, orderBy: { revision: 'desc' } })
  return { course, disclosureHash, latest,
    current: Boolean(latest?.allowed && latest.trainerId === course.creatorId && latest.disclosureHash === disclosureHash) }
}

export async function readMathSupportTrainerSharing(scope: Scope, runId: string) {
  const row = await prisma.mathSupportSelfRun.findUnique({ where: { id: runId } })
  if (!row) throw unavailable()
  const { course, disclosureHash, latest, current } = await trainerSharingScope(prisma, scope, row)
  return { trainer: course.creator.nickname || course.creator.username, course: course.title,
    text: trainerText, disclosureHash, allowed: current, revision: latest?.revision ?? 0 }
}

export async function updateMathSupportTrainerSharing(scope: Scope, runId: string, commandKey: string, input: TrainerDecision) {
  const initial = await prisma.mathSupportSelfRun.findFirst({ where: { id: runId, respondentId: scope.actor.userId } })
  if (!initial) throw unavailable()
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM math_support_self_runs WHERE id = ${runId} FOR UPDATE`
    const row = await tx.mathSupportSelfRun.findUnique({ where: { id: runId } })
    if (!row) throw unavailable()
    const { course, disclosureHash, latest } = await trainerSharingScope(tx, scope, row)
    const prior = await tx.mathSupportTrainerDecision.findUnique({ where: { runId_commandKey: { runId, commandKey } } })
    if (prior) {
      if (input.allowed !== prior.allowed || input.disclosureHash !== prior.disclosureHash
        || input.revision + 1 !== prior.revision) throw stale()
      return { allowed: prior.allowed, revision: prior.revision }
    }
    if (disclosureHash !== input.disclosureHash || (latest?.revision ?? 0) !== input.revision) throw stale()
    const revision = input.revision + 1
    await tx.mathSupportTrainerDecision.create({ data: {
      id: randomUUID(), runId, trainerId: course.creatorId, revision, disclosureHash, commandKey, allowed: input.allowed,
    } })
    return { allowed: input.allowed, revision }
  })
}

async function trainerReportScope(actor: Actor, runId: string) {
  if (actor.role !== 'TEACHER' || !['LEGACY', 'TRAINING'].includes(actor.accountDomain ?? '')) throw unavailable()
  const row = await prisma.mathSupportSelfRun.findFirst({ where: { id: runId, realm: 'TRAINING', status: 'FINAL',
    course: { creatorId: actor.userId, ...trainingCourseScope } },
  })
  if (!row) throw unavailable()
  const respondent = await prisma.user.findUnique({ where: { id: row.respondentId },
    select: { role: true, platformRole: true, accountDomain: true, username: true, nickname: true },
  })
  if (respondent?.accountDomain !== 'TRAINING' && respondent?.accountDomain !== 'LEGACY') throw unavailable()
  const scope: Scope = { realm: 'TRAINING', actor: { userId: row.respondentId, role: respondent.role,
    platformRole: respondent.platformRole, accountDomain: respondent.accountDomain } }
  const { current, course } = await trainerSharingScope(prisma, scope, row)
  if (!current || course.creatorId !== actor.userId) throw unavailable()
  return { row, scope, course: course.title, respondent: respondent.nickname || respondent.username }
}

export async function readMathSupportTrainerReport(actor: Actor, runId: string) {
  const delivery = await trainerReportScope(actor, runId)
  const source = await readMathSupportSelfReport(delivery.scope, delivery.row.id)
  if (source.status !== 'READY') throw unavailable()
  // Recheck the independently revocable disclosure after resolving the immutable source.
  await trainerReportScope(actor, runId)
  return { status: 'READY', respondent: delivery.respondent, course: delivery.course, band: delivery.row.band,
    generatedAt: source.generatedAt, actionCards: source.actionCards, report: { title: source.report.title, revision: source.report.revision,
      cards: source.report.cards.map(card => ({ type: card.type, text: card.text })), audience: 'TRAINER' as const } }
}

export async function listMathSupportTrainerReports(actor: Actor) {
  if (actor.role !== 'TEACHER' || !['LEGACY', 'TRAINING'].includes(actor.accountDomain ?? '')) throw unavailable()
  const candidates = await prisma.$queryRaw<{ id: string }[]>`
    SELECT r.id FROM math_support_self_runs r
    JOIN courses c ON c.id = r.course_id AND c.creator_id = ${actor.userId}
    JOIN LATERAL (
      SELECT trainer_id, allowed FROM math_support_trainer_decisions d WHERE d.run_id = r.id ORDER BY d.revision DESC LIMIT 1
    ) decision ON decision.allowed AND decision.trainer_id = ${actor.userId}
    WHERE r.realm = 'TRAINING' AND r.status = 'FINAL'
    ORDER BY r.created_at DESC, r.id
    LIMIT 50
  `
  const reports = []
  for (const candidate of candidates) {
    try {
      const scope = await trainerReportScope(actor, candidate.id)
      reports.push({ id: candidate.id, respondent: scope.respondent, course: scope.course, band: scope.row.band })
    } catch (error) {
      if (!(error instanceof MathSupportEpisodeError) || error.statusCode !== 404) throw error
    }
  }
  return { reports }
}
