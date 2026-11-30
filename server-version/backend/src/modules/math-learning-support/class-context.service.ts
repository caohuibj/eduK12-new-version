import { randomUUID } from 'node:crypto'
import { type MathSupportClassContext, type MathSupportEpisode, type Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { createAttemptConsent } from '../assessment-identity/identity'
import { canonicalHash } from '../assessment-runtime/canonical'
import { loadCompositePublicationPlan } from '../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../assessment-runtime/public-templates'
import { startCompositeWholeV2Attempt } from '../composite/whole-v2.routes'
import { appendAudit, executeCommand } from '../organization/service'
import { classAuthority, MathSupportEpisodeError } from './episode.service'
import {
  assertMathSupportIntakeOpen, assertMathSupportPilotAdmission, persistMathSupportRolePublication,
  prepareMathSupportRolePublication, readMathSupportFrozenEpisode,
} from './role-publication'

type Tx = Prisma.TransactionClient
type Actor = Pick<AuthenticatedPrincipal, 'userId' | 'platformRole' | 'role' | 'accountDomain'>
type FrozenEpisode = ReturnType<typeof readMathSupportFrozenEpisode>
const consentVersion = 'math-support-school-class-v1'
const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_TASK_UNAVAILABLE')
const changed = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_CLASS_CONTEXT_CHANGED')
const classStatuses = ['INVITED', 'STARTED', 'FINAL']

function freezeClassContext(scope: { schoolId: string; classId: string; periodId: string; band: string; teacherId: string }, frozen: FrozenEpisode) {
  return {
    ...scope, schemaVersion: 1,
    manifestHash: frozen.mathSupportManifestHash, period: frozen.period,
    retentionPolicy: frozen.retentionPolicy, bindings: frozen.materialBindings.TEACHER_CLASS,
  }
}

function readClassSnapshot(row: MathSupportClassContext) {
  const snapshot = row.snapshot as ReturnType<typeof freezeClassContext>
  if (snapshot.schemaVersion !== 1 || snapshot.schoolId !== row.schoolId || snapshot.classId !== row.classId
    || snapshot.periodId !== row.periodId || snapshot.period?.id !== row.periodId || snapshot.band !== row.band
    || snapshot.teacherId !== row.teacherId || snapshot.retentionPolicy?.id !== row.retentionPolicyId
    || canonicalHash(snapshot) !== row.snapshotHash) throw changed()
  return snapshot
}

async function assertTeacher(tx: Tx, scope: { schoolId: string; classId: string; teacherId: string }, actor?: Actor) {
  if (actor && (actor.userId !== scope.teacherId || actor.accountDomain !== 'SCHOOL'
    || (actor.role !== 'TEACHER' && actor.role !== 'ADMIN'))) throw unavailable()
  const now = new Date()
  const [entitlement, user] = await Promise.all([
    tx.educationProductEntitlement.findFirst({ where: { organizationId: scope.schoolId, product: 'HUISCHOOL',
      status: 'ACTIVE' }, select: { organizationId: true } }),
    tx.user.findFirst({ where: { id: scope.teacherId, accountDomain: 'SCHOOL', role: { in: ['TEACHER', 'ADMIN'] },
      isActive: true, isFrozen: false, mustChangePassword: false, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    }, select: { id: true } }),
  ])
  if (!entitlement || !user) throw unavailable()
  const access = await classAuthority(tx, { userId: scope.teacherId, platformRole: actor?.platformRole ?? 'STANDARD' }, scope, true)
  if (access.explicitDenies.some(denied => denied === 'EDUCATION_ACCESS' || denied === 'HUISCHOOL_ACCESS')) throw unavailable()
}

export async function ensureMathSupportClassContext(tx: Tx, input: {
  episode: MathSupportEpisode; frozen: FrozenEpisode; teacherId: string; creatorId: string
}) {
  const { episode, frozen, teacherId, creatorId } = input
  const { schoolId, classId, periodId, band } = episode
  const scope = { schoolId, classId, periodId, band, teacherId }
  await assertTeacher(tx, scope)
  const [room] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM organization_units WHERE organization_id = ${schoolId}
      AND id = ${classId} AND unit_kind = 'CLASS' FOR UPDATE
  `
  if (!room) throw unavailable()
  const snapshot = freezeClassContext(scope, frozen)
  const snapshotHash = canonicalHash(snapshot)
  const existing = await tx.mathSupportClassContext.findUnique({ where: { schoolId_classId_periodId_band_teacherId: scope } })
  if (existing) {
    readClassSnapshot(existing)
    if (existing.snapshotHash !== snapshotHash || !classStatuses.includes(existing.status)) throw changed()
    return existing.id
  }

  const id = randomUUID()
  const { plan, coverage } = prepareMathSupportRolePublication(episode, 'TEACHER_CLASS')
  const publicationHash = await persistMathSupportRolePublication(tx, { plan, creatorId, scopeId: id })
  await tx.mathSupportClassContext.create({ data: {
    id, ...scope, retentionPolicyId: episode.retentionPolicyId, snapshot, snapshotHash,
    compositeId: plan.compositeId, publicationHash, coverage,
  } })
  return id
}

export async function loadMathSupportClassContext(tx: Tx, input: {
  actor: Actor; id?: string; attemptId?: string; lock?: boolean
}) {
  const where = input.id ? { id: input.id } : { attemptId: input.attemptId! }
  if (input.lock) {
    if (input.id) {
      await tx.$queryRaw`SELECT id FROM math_support_class_contexts WHERE id = ${input.id} FOR UPDATE`
    } else {
      await tx.$queryRaw`SELECT id FROM math_support_class_contexts WHERE attempt_id = ${input.attemptId!} FOR UPDATE`
    }
  }
  const context = await tx.mathSupportClassContext.findUnique({ where })
  if (!context || !classStatuses.includes(context.status)) throw unavailable()
  await assertTeacher(tx, context, input.actor)
  return { context, snapshot: readClassSnapshot(context) }
}

function classroomNotice(context: MathSupportClassContext, snapshot: ReturnType<typeof readClassSnapshot>) {
  const notices = {
    title: '班级数学教学支持', detail: '记录本人在当前班级提供的数学学习支持。请按实际情况填写，不填写学生姓名。',
    sourceAccess: '本人可查看自己的课堂记录。学校按当前职责及资料权限提供教学支持。',
    retentionNotice: snapshot.retentionPolicy.notice, retentionDays: snapshot.retentionPolicy.retentionDays,
  }
  const disclosureHash = canonicalHash({ consentVersion, contextId: context.id, snapshotHash: context.snapshotHash, notices })
  return { ...notices, disclosureHash, purpose: 'math-support:class:' + context.id,
    visibilityScope: 'math-support:' + context.schoolId + ':' + disclosureHash }
}

function findClassroomConsent(tx: Tx, teacherId: string, notice: ReturnType<typeof classroomNotice>, exactConsentId?: string) {
  return tx.assessmentAttemptConsent.findFirst({
    where: { ...(exactConsentId ? { id: exactConsentId } : {}), purpose: notice.purpose, visibilityScope: notice.visibilityScope,
      consentVersion, subjectUserId: teacherId, respondentUserId: teacherId, respondentType: 'SELF',
      acceptedAt: { lte: new Date() }, revokedAt: null, supersedingConsent: null,
      OR: [{ priorConsentId: null }, { priorConsent: { revokedAt: null } }] },
    orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
  })
}

export async function verifyMathSupportClassroomConsent(tx: Tx, context: MathSupportClassContext, snapshot: ReturnType<typeof readClassSnapshot>,
  exactConsentId?: string, lock = false) {
  const notice = classroomNotice(context, snapshot)
  let consent = await findClassroomConsent(tx, context.teacherId, notice, exactConsentId)
  if (lock && consent) {
    await tx.$queryRaw`SELECT id FROM assessment_attempt_consents WHERE id = ${consent.id} FOR SHARE`
    consent = await findClassroomConsent(tx, context.teacherId, notice, consent.id)
  }
  if (!consent) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_CONSENT_REQUIRED')
  return consent
}

async function readRoomName(context: MathSupportClassContext) {
  const [room] = await prisma.$queryRaw<{ name: string }[]>`
    SELECT name FROM organization_units WHERE organization_id = ${context.schoolId}
      AND id = ${context.classId} AND unit_kind = 'CLASS'
  `
  if (!room) throw unavailable()
  return room.name
}

export async function readMathSupportClassroom(actor: Actor, id: string) {
  const { context, snapshot } = await loadMathSupportClassContext(prisma, { id, actor })
  const notice = classroomNotice(context, snapshot)
  const consentAccepted = Boolean(await findClassroomConsent(prisma, actor.userId, notice))
  return {
    id, classContextId: id, classId: context.classId, band: context.band, role: 'TEACHER_CLASS' as const,
    status: context.status, attemptId: context.attemptId, period: { from: snapshot.period.startsOn, to: snapshot.period.endsOn },
    subjectLabel: await readRoomName(context), coverage: context.coverage, notice, consentAccepted, waitingForGuardian: false,
  }
}

export async function acceptMathSupportClassroomConsent(input: {
  actor: Actor; id: string; commandKey: string; request: { disclosureHash: string; accepted: true }
}) {
  const { actor, id, request, commandKey } = input
  const { context: initial } = await loadMathSupportClassContext(prisma, { id, actor })
  return executeCommand({
    organizationId: initial.schoolId, meta: { actorUserId: actor.userId, commandKey },
    payload: { operation: 'MATH_SUPPORT_CLASSROOM_CONSENT', id, request },
    work: async (tx, domainEventId) => {
      const { context, snapshot } = await loadMathSupportClassContext(tx, { id, actor, lock: true })
      const notice = classroomNotice(context, snapshot)
      if (notice.disclosureHash !== request.disclosureHash) throw changed()
      const prior = await findClassroomConsent(tx, actor.userId, notice)
      if (prior) return { accepted: true }
      const consent = createAttemptConsent({ consentVersion, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
        respondentType: 'SELF', respondentUserId: actor.userId, subjectUserId: actor.userId,
      })
      await tx.assessmentAttemptConsent.create({ data: {
        id: consent.consentId, subjectUserId: consent.subjectUserId, respondentUserId: consent.respondentUserId,
        respondentType: consent.respondentType, acceptedAt: new Date(consent.acceptedAt!), purpose: consent.purpose,
        consentVersion, consentHash: consent.consentHash, visibilityScope: consent.visibilityScope, shareTargetsJson: [],
      } })
      await appendAudit(tx, { organizationId: context.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_CLASSROOM_CONSENT_ACCEPTED', targetType: 'MATH_SUPPORT_CLASS_CONTEXT', targetId: id,
        payload: { disclosureHash: notice.disclosureHash } })
      return { accepted: true }
    },
  })
}

export async function startMathSupportClassroom(actor: Actor, id: string, commandKey: string) {
  const initial = await loadMathSupportClassContext(prisma, { id, actor })
  await verifyMathSupportClassroomConsent(prisma, initial.context, initial.snapshot)
  return executeCommand({
    organizationId: initial.context.schoolId, meta: { actorUserId: actor.userId, commandKey },
    payload: { operation: 'MATH_SUPPORT_CLASSROOM_START', id },
    work: async (tx, domainEventId) => {
      const { context, snapshot } = await loadMathSupportClassContext(tx, { id, actor, lock: true })
      if (context.attemptId) {
        const attempt = await tx.compositeAssessmentAttempt.findUnique({ where: { id: context.attemptId } })
        if (!attempt?.consentId || attempt.userId !== actor.userId
          || attempt.subjectUserId !== actor.userId || attempt.publicationHash !== context.publicationHash
          || attempt.compositeAssessmentId !== context.compositeId) throw unavailable()
        await verifyMathSupportClassroomConsent(tx, context, snapshot, attempt.consentId, true)
        return { attemptId: attempt.id, attemptEpoch: attempt.attemptEpoch, publicationHash: context.publicationHash }
      }
      assertMathSupportPilotAdmission(context.schoolId, context.band, snapshot.manifestHash)
      assertMathSupportIntakeOpen(snapshot)
      const consent = await verifyMathSupportClassroomConsent(tx, context, snapshot, undefined, true)
      const plan = await loadCompositePublicationPlan(context.publicationHash, publicTemplatesForDatabase(tx))
      if (plan.compositeId !== context.compositeId) throw changed()
      const attempt = await startCompositeWholeV2Attempt(tx, { id: randomUUID(), compositeAssessmentId: context.compositeId, plan,
        participantKey: 'math-support:class:' + id, attemptNo: 1, userId: actor.userId, subjectUserId: actor.userId,
        respondentUserId: actor.userId, respondentType: consent.respondentType, consentId: consent.id, receiptOnly: true })
      await tx.mathSupportClassContext.update({ where: { id }, data: { attemptId: attempt.attemptId, status: 'STARTED' } })
      await appendAudit(tx, { organizationId: context.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_CLASSROOM_STARTED', targetType: 'MATH_SUPPORT_CLASS_CONTEXT', targetId: id, payload: {} })
      return { attemptId: attempt.attemptId, attemptEpoch: attempt.attemptEpoch, publicationHash: attempt.publicationHash }
    },
  })
}

export async function listOwnMathSupportClassrooms(actor: Actor) {
  if (actor.accountDomain !== 'SCHOOL' || (actor.role !== 'TEACHER' && actor.role !== 'ADMIN')) return []
  const rows = await prisma.mathSupportClassContext.findMany({ where: { teacherId: actor.userId, status: { in: classStatuses } },
    select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30 })
  const result = []
  for (const { id } of rows) {
    try {
      const { context } = await loadMathSupportClassContext(prisma, { actor, id })
      result.push({ id, classContextId: id, role: 'TEACHER_CLASS' as const, status: context.status,
        band: context.band, subjectLabel: await readRoomName(context), assignedAt: context.createdAt.toISOString() })
    } catch (error) {
      if (!(error instanceof MathSupportEpisodeError) || error.statusCode !== 404) throw error
    }
  }
  return result
}
