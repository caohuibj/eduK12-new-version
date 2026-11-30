import { randomUUID } from 'node:crypto'
import { Prisma, type MathSupportEpisode, type MathSupportRoleLink } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { createAttemptConsent } from '../assessment-identity/identity'
import { canonicalHash } from '../assessment-runtime/canonical'
import { loadCompositePublicationPlan } from '../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../assessment-runtime/public-templates'
import { startCompositeWholeV2Attempt } from '../composite/whole-v2.routes'
import { appendAudit, executeCommand } from '../organization/service'
import { ensureMathSupportClassContext, listOwnMathSupportClassrooms } from './class-context.service'
import { readMathSupportCognitivePins } from './reuse-cognitive'
import { readMathSupportScalePins } from './reuse-measurements'
import { assertEditor, classAuthority, MathSupportEpisodeError } from './episode.service'
import {
  assertMathSupportIntakeOpen, assertMathSupportPilotAdmission, persistMathSupportRolePublication, prepareMathSupportRolePublication, readMathSupportFrozenEpisode,
} from './role-publication'

type Tx = Prisma.TransactionClient
type Person = Pick<AuthenticatedPrincipal, 'userId' | 'platformRole' | 'role' | 'accountDomain'>
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const uuid = z.string().guid()
const independentRole = z.enum(['STUDENT', 'PARENT', 'TEACHER_OBSERVER'])
type IndependentRole = z.infer<typeof independentRole>

export const assignmentRequestSchema = z.object({
  snapshotHash: digest,
  permittedRespondents: z.object({
    parentIds: z.array(uuid).max(2).default([]), teacherObserverId: uuid.optional(), teacherClassId: uuid.optional(),
  }).strict().default({ parentIds: [] }),
}).strict().refine(({ permittedRespondents }) => new Set(permittedRespondents.parentIds).size === permittedRespondents.parentIds.length)
export const consentRequestSchema = z.object({ disclosureHash: digest, accepted: z.literal(true) }).strict()
type ConsentRequest = z.infer<typeof consentRequestSchema>

const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_TASK_UNAVAILABLE')
const conflict = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
const openEpisode = (episode: MathSupportEpisode) => ['ASSIGNED', 'IN_PROGRESS', 'REPORT_READY', 'FOLLOW_UP'].includes(episode.status)

async function lockEpisode(tx: Tx, episodeId: string) {
  await tx.$queryRaw`SELECT id FROM math_support_episodes WHERE id = ${episodeId} FOR UPDATE`
  const episode = await tx.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!episode) throw unavailable()
  return episode
}

async function parentRelationship(tx: Tx, studentId: string, parentId: string, relationshipId?: string | null, lock = false) {
  const now = new Date()
  const relationship = await tx.parentStudentRelationship.findFirst({
    where: {
      ...(relationshipId ? { id: relationshipId } : {}), studentUserId: studentId, parentUserId: parentId,
      status: 'ACTIVE', approvedAt: { lte: now }, revokedAt: null,
      parent: { accountDomain: 'SCHOOL', role: 'PARENT', isActive: true, isFrozen: false,
        mustChangePassword: false, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    }, select: { id: true },
  })
  if (!relationship) throw unavailable()
  if (lock) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${parentId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM parent_student_relationships WHERE id = ${relationship.id} FOR SHARE`
    return parentRelationship(tx, studentId, parentId, relationship.id)
  }
  return relationship.id
}

export async function assertStudentEnrollment(tx: Tx, episode: MathSupportEpisode, lock = false) {
  const now = new Date()
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT student.id
    FROM campus_student_enrollments enrollment
    JOIN campus_class_admissions admission ON admission.organization_id = enrollment.organization_id
      AND admission.class_unit_id = enrollment.class_unit_id AND admission.status = 'APPROVED'
    JOIN users student ON student.id = enrollment.user_id AND student.account_domain = 'SCHOOL'
      AND student.role = 'STUDENT' AND student.is_active AND NOT student.is_frozen AND NOT student.must_change_password
      AND (student.expires_at IS NULL OR student.expires_at > ${now})
    JOIN organizations school ON school.id = enrollment.organization_id
      AND school.product_domain = 'SCHOOL' AND school.status = 'ACTIVE'
    JOIN education_product_entitlements entitlement ON entitlement.organization_id = school.id
      AND entitlement.product = 'HUISCHOOL' AND entitlement.status = 'ACTIVE'
    WHERE enrollment.user_id = ${episode.subjectStudentId} AND enrollment.organization_id = ${episode.schoolId}
      AND enrollment.class_unit_id = ${episode.classId} AND enrollment.status = 'APPROVED'
      AND NOT EXISTS (SELECT 1 FROM organization_access_denies deny WHERE deny.organization_id = school.id
        AND deny.user_id = student.id AND deny.lifted_at IS NULL
        AND deny.permission IN ('*', 'EDUCATION_ACCESS', 'HUISCHOOL_ACCESS', 'ASSESSMENT_DELIVERY'))
    ${lock ? Prisma.sql`FOR SHARE OF enrollment, admission, student, school, entitlement` : Prisma.empty}
  `
  if (!row) throw unavailable()
}

async function assertCurrentRespondent(tx: Tx, episode: MathSupportEpisode, link: MathSupportRoleLink, actor: Person, lock: boolean) {
  const history = link.status === 'FINAL' && ['CANCELLED', 'CLOSED'].includes(episode.status)
  if ((!openEpisode(episode) && !history) || link.respondentId !== actor.userId || actor.accountDomain !== 'SCHOOL'
    || !['INVITED', 'STARTED', 'FINAL'].includes(link.status)) throw unavailable()
  const role = independentRole.parse(link.role)
  await assertStudentEnrollment(tx, episode, lock)
  if (role === 'STUDENT') {
    if (actor.role !== 'STUDENT' || episode.subjectStudentId !== link.respondentId) throw unavailable()
  } else if (role === 'PARENT') {
    if (actor.role !== 'PARENT' || !link.relationshipId) throw unavailable()
    await parentRelationship(tx, episode.subjectStudentId, actor.userId, link.relationshipId, lock)
  } else {
    if (actor.role !== 'TEACHER' && actor.role !== 'ADMIN') throw unavailable()
    await classAuthority(tx, actor, episode, true)
  }
}

export async function loadMathSupportRole(
  tx: Tx, input: { actor: Person; id?: string; attemptId?: string; lock?: boolean },
) {
  const where = input.id ? { id: input.id } : { attemptId: input.attemptId! }
  let link = await tx.mathSupportRoleLink.findUnique({ where })
  if (!link || link.respondentId !== input.actor.userId) throw unavailable()
  const episode = input.lock ? await lockEpisode(tx, link.episodeId)
    : await tx.mathSupportEpisode.findUnique({ where: { id: link.episodeId } })
  if (!episode) throw unavailable()
  if (input.lock) {
    await tx.$queryRaw`SELECT id FROM math_support_role_links WHERE id = ${link.id} FOR UPDATE`
    link = await tx.mathSupportRoleLink.findUnique({ where })
    if (!link) throw unavailable()
  }
  await assertCurrentRespondent(tx, episode, link, input.actor, Boolean(input.lock))
  const snapshot = readMathSupportFrozenEpisode(episode)
  return { episode, link, snapshot }
}

export async function assignMathSupportEpisode(input: {
  actor: Person; episodeId: string; revision: number; commandKey: string; request: z.input<typeof assignmentRequestSchema>
}) {
  const request = assignmentRequestSchema.parse(input.request)
  const initial = await prisma.mathSupportEpisode.findUnique({ where: { id: input.episodeId } })
  if (!initial) throw unavailable()
  await assertEditor(prisma, input.actor, initial)
  return executeCommand({
    organizationId: initial.schoolId, meta: { actorUserId: input.actor.userId, commandKey: input.commandKey },
    payload: { operation: 'MATH_SUPPORT_ASSIGN', episodeId: input.episodeId, revision: input.revision, request },
    work: async (tx, domainEventId) => {
      const episode = await lockEpisode(tx, input.episodeId)
      await assertEditor(tx, input.actor, episode)
      await assertStudentEnrollment(tx, episode, true)
      if (episode.status !== 'DRAFT' || episode.revision !== input.revision || episode.snapshotHash !== request.snapshotHash)
        throw conflict()
      const snapshot = readMathSupportFrozenEpisode(episode)
      assertMathSupportPilotAdmission(episode.schoolId, episode.band, snapshot.mathSupportManifestHash)
      assertMathSupportIntakeOpen(snapshot)
      if (episode.band === 'K' && (snapshot.ageMonths ?? 0) < 48)
        throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_PRESCHOOL_AGE_NOT_ELIGIBLE')
      const sourceSlots = snapshot.definition.roles.STUDENT
      const pins = snapshot.reuseScalePins ?? {}
      const cognitivePins = snapshot.reuseCognitivePins ?? {}
      if (sourceSlots.some(slot => slot.state === 'READY_TO_RESOLVE' && slot.tool.origin === 'REUSE'
        && !pins[slot.slotKey] && !cognitivePins[slot.slotKey]))
        throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_EXACT_SCHOOL_SOURCE_REQUIRED')
      const scaleSources = await readMathSupportScalePins(tx, { schoolId: episode.schoolId, holderId: episode.responsibleActorId,
        pins, slots: sourceSlots }, { lock: true, withMaterials: true })
      const cognitiveSources = await readMathSupportCognitivePins(tx, { schoolId: episode.schoolId, holderId: episode.responsibleActorId,
        pins: cognitivePins, slots: sourceSlots }, { lock: true, withMaterials: true })
      if (!scaleSources.valid || !cognitiveSources.valid) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_EXACT_SCHOOL_SOURCE_CHANGED')
      const selected: Array<{ role: IndependentRole; respondentId: string; relationshipId: string | null }> = [
        { role: 'STUDENT', respondentId: episode.subjectStudentId, relationshipId: null },
      ]
      for (const respondentId of request.permittedRespondents.parentIds) {
        const relationshipId = await parentRelationship(tx, episode.subjectStudentId, respondentId, null, true)
        selected.push({ role: 'PARENT', respondentId, relationshipId })
      }
      const teacher = request.permittedRespondents.teacherObserverId
      if (teacher) {
        await classAuthority(tx, { userId: teacher, platformRole: 'STANDARD' }, episode, true)
        selected.push({ role: 'TEACHER_OBSERVER', respondentId: teacher, relationshipId: null })
      }
      const classroomTeacherId = request.permittedRespondents.teacherClassId
      const classContextId = classroomTeacherId ? await ensureMathSupportClassContext(tx, {
        episode, frozen: snapshot, teacherId: classroomTeacherId, creatorId: input.actor.userId,
      }) : null
      const assignmentIds: string[] = []
      for (const entry of selected) {
        const { plan, coverage } = prepareMathSupportRolePublication(episode, entry.role, scaleSources.materials, cognitiveSources.materials)
        const publicationHash = await persistMathSupportRolePublication(tx, {
          plan, creatorId: input.actor.userId, scopeId: episode.id,
        })
        const id = randomUUID()
        await tx.mathSupportRoleLink.create({ data: {
          id, episodeId: episode.id, ...entry, compositeId: plan.compositeId, publicationHash, coverage,
        } })
        assignmentIds.push(id)
      }
      await tx.mathSupportEpisode.update({ where: { id: episode.id }, data: {
        status: 'ASSIGNED', revision: { increment: 1 }, classContextId,
      } })
      await appendAudit(tx, { organizationId: episode.schoolId, actorUserId: input.actor.userId, domainEventId,
        action: 'MATH_SUPPORT_ROLES_ASSIGNED', targetType: 'MATH_SUPPORT_EPISODE', targetId: episode.id,
        payload: { snapshotHash: snapshot.snapshotHash, roles: selected.map(entry => entry.role), classContextId } })
      return { id: episode.id, revision: episode.revision + 1, snapshotHash: snapshot.snapshotHash,
        status: 'ASSIGNED', assignmentIds, ...(classContextId ? { classContextId } : {}) }
    },
  })
}

const consentVersion = 'math-support-school-v1'
function consentNotice(episode: MathSupportEpisode, role: IndependentRole | 'GUARDIAN', assignmentId?: string) {
  const snapshot = readMathSupportFrozenEpisode(episode)
  const detail = role === 'GUARDIAN' ? '同意孩子参加数学学习支持活动。孩子可跳过问题或结束活动。' :
    role === 'STUDENT' ? '记录这次数学活动和作答。可以跳过问题、暂停或结束活动。' :
      '记录本人填写的数学学习支持情况。请按实际情况填写，可以跳过问题或结束活动。'
  const sourceAccess = '本人可查看获准的结果。学校按当前职责和资料权限提供学习支持，报告不用于成绩、诊断或排名。'
  const notices = { title: '数学学习支持', detail, sourceAccess, retentionNotice: snapshot.retentionPolicy.notice,
    retentionDays: snapshot.retentionPolicy.retentionDays, responsibleActorId: episode.responsibleActorId }
  const disclosureHash = canonicalHash({ consentVersion, snapshotHash: snapshot.snapshotHash, role, assignmentId: assignmentId ?? null, notices })
  return {
    ...notices, disclosureHash,
    purpose: `math-support:${episode.id}:${assignmentId ?? 'guardian'}`,
    visibilityScope: `math-support:${episode.schoolId}:${disclosureHash}`,
  }
}

async function readCurrentConsent(tx: Tx, episode: MathSupportEpisode, respondentId: string, notice: ReturnType<typeof consentNotice>, exactConsentId?: string) {
  return tx.assessmentAttemptConsent.findFirst({
    where: { ...(exactConsentId ? { id: exactConsentId } : {}), purpose: notice.purpose, visibilityScope: notice.visibilityScope,
      consentVersion, subjectUserId: episode.subjectStudentId, respondentUserId: respondentId,
      acceptedAt: { lte: new Date() }, revokedAt: null, supersedingConsent: null,
      OR: [{ priorConsentId: null }, { priorConsent: { revokedAt: null } }],
    }, orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
  })
}

export async function verifyGuardianConsent(tx: Tx, episode: MathSupportEpisode, lock: boolean, allowedGuardianIds?: readonly string[]) {
  const notice = consentNotice(episode, 'GUARDIAN')
  const consents = await tx.assessmentAttemptConsent.findMany({
    where: { purpose: notice.purpose, visibilityScope: notice.visibilityScope, consentVersion,
      subjectUserId: episode.subjectStudentId, respondentType: 'PARENT',
      ...(allowedGuardianIds ? { respondentUserId: { in: [...allowedGuardianIds] } } : {}),
      acceptedAt: { lte: new Date() }, revokedAt: null, supersedingConsent: null,
      OR: [{ priorConsentId: null }, { priorConsent: { revokedAt: null } }],
    }, distinct: ['respondentUserId'], select: { id: true, respondentUserId: true },
  })
  for (const { id, respondentUserId } of consents) {
    if (!respondentUserId) continue
    try {
      await parentRelationship(tx, episode.subjectStudentId, respondentUserId, null, lock)
      if (lock) {
        await tx.$queryRaw`SELECT id FROM assessment_attempt_consents WHERE id = ${id} FOR SHARE`
        if (!await readCurrentConsent(tx, episode, respondentUserId, notice, id)) continue
      }
      return
    } catch (error) {
      if (!(error instanceof MathSupportEpisodeError) || error.statusCode !== 404) throw error
    }
  }
  throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_GUARDIAN_CONSENT_REQUIRED')
}

export async function verifyMathSupportRoleConsent(tx: Tx, episode: MathSupportEpisode, link: MathSupportRoleLink, exactConsentId?: string, lock = false) {
  const role = independentRole.parse(link.role)
  await verifyGuardianConsent(tx, episode, lock)
  const notice = consentNotice(episode, role, link.id)
  let consent = await readCurrentConsent(tx, episode, link.respondentId, notice, exactConsentId)
  if (lock && consent) {
    await tx.$queryRaw`SELECT id FROM assessment_attempt_consents WHERE id = ${consent.id} FOR SHARE`
    consent = await readCurrentConsent(tx, episode, link.respondentId, notice, consent.id)
  }
  if (!consent) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_CONSENT_REQUIRED')
  return consent
}

async function subjectLabel(episode: MathSupportEpisode, role: string) {
  if (role === 'STUDENT') return undefined
  const student = await prisma.user.findUnique({ where: { id: episode.subjectStudentId }, select: { username: true } })
  return student?.username
}

export async function readMathSupportRole(actor: Person, id: string) {
  const { episode, link } = await loadMathSupportRole(prisma, { id, actor })
  const notice = consentNotice(episode, independentRole.parse(link.role), id)
  const consentAccepted = Boolean(await readCurrentConsent(prisma, episode, actor.userId, notice))
  let waitingForGuardian = false
  if (link.status === 'INVITED') {
    try {
      await verifyGuardianConsent(prisma, episode, false)
    } catch (error) {
      if (!(error instanceof MathSupportEpisodeError) || error.code !== 'MATH_SUPPORT_GUARDIAN_CONSENT_REQUIRED') throw error
      waitingForGuardian = true
    }
  }
  return { id, episodeId: episode.id, role: link.role, status: link.status, attemptId: link.attemptId,
    canViewImplementation: link.role === 'TEACHER_OBSERVER' && episode.responsibleActorId === actor.userId,
    episodeStatus: episode.status, ...(link.role === 'STUDENT' && episode.retestUse ? { retestUse: episode.retestUse } : {}),
    subjectLabel: await subjectLabel(episode, link.role), coverage: link.coverage, notice, consentAccepted, waitingForGuardian }
}

async function guardianScope(tx: Tx, actor: Person, episode: MathSupportEpisode, forClassSharing = false) {
  if (actor.accountDomain !== 'SCHOOL' || actor.role !== 'PARENT'
    || (!openEpisode(episode) && !(forClassSharing && episode.status === 'CLOSED'))) throw unavailable()
  await assertStudentEnrollment(tx, episode)
  await parentRelationship(tx, episode.subjectStudentId, actor.userId)
  return consentNotice(episode, 'GUARDIAN')
}

export async function authorizeMathSupportGuardianSharing(tx: Tx, actor: Person, episode: MathSupportEpisode) {
  const notice = await guardianScope(tx, actor, episode, true)
  if (!await readCurrentConsent(tx, episode, actor.userId, notice)) {
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_GUARDIAN_CONSENT_REQUIRED')
  }
}

export async function readMathSupportGuardianNotice(actor: Person, episodeId: string) {
  const episode = await prisma.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!episode) throw unavailable()
  return guardianScope(prisma, actor, episode)
}

export async function acceptMathSupportConsent(input: {
  actor: Person; id: string; kind: 'ROLE' | 'GUARDIAN'; commandKey: string; request: ConsentRequest;
}) {
  const prior = input.kind === 'ROLE'
    ? (await loadMathSupportRole(prisma, { id: input.id, actor: input.actor })).episode
    : await prisma.mathSupportEpisode.findUnique({ where: { id: input.id } })
  if (!prior) throw unavailable()
  if (input.kind === 'GUARDIAN') await guardianScope(prisma, input.actor, prior)
  return executeCommand({
    organizationId: prior.schoolId, meta: { actorUserId: input.actor.userId, commandKey: input.commandKey },
    payload: { operation: 'MATH_SUPPORT_CONSENT', id: input.id, kind: input.kind, request: input.request },
    work: async (tx, domainEventId) => {
      const scoped = input.kind === 'ROLE' ? await loadMathSupportRole(tx, { id: input.id, actor: input.actor, lock: true }) : null
      const episode = scoped?.episode ?? await lockEpisode(tx, input.id)
      if (!openEpisode(episode)) throw unavailable()
      const notice = scoped ? consentNotice(episode, independentRole.parse(scoped.link.role), scoped.link.id)
        : await guardianScope(tx, input.actor, episode)
      if (input.request.disclosureHash !== notice.disclosureHash) throw conflict()
      const current = await readCurrentConsent(tx, episode, input.actor.userId, notice)
      if (current) return { accepted: true }
      const respondentType = scoped?.link.role === 'STUDENT' ? 'SELF' : scoped?.link.role === 'TEACHER_OBSERVER' ? 'TEACHER' : 'PARENT'
      const consent = createAttemptConsent({ consentVersion, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
        subjectUserId: episode.subjectStudentId, respondentUserId: input.actor.userId, respondentType })
      await tx.assessmentAttemptConsent.create({ data: {
        id: consent.consentId, subjectUserId: consent.subjectUserId, respondentUserId: consent.respondentUserId,
        respondentType: consent.respondentType, acceptedAt: new Date(consent.acceptedAt!), purpose: consent.purpose,
        consentVersion, consentHash: consent.consentHash, visibilityScope: consent.visibilityScope, shareTargetsJson: [],
      } })
      await appendAudit(tx, { organizationId: episode.schoolId, actorUserId: input.actor.userId, domainEventId,
        action: 'MATH_SUPPORT_CONSENT_ACCEPTED', targetType: 'MATH_SUPPORT_EPISODE', targetId: episode.id,
        payload: { assignmentId: scoped?.link.id ?? null, disclosureHash: notice.disclosureHash } })
      return { accepted: true }
    },
  })
}

export async function startMathSupportRole(actor: Person, id: string, commandKey: string) {
  const scope = await loadMathSupportRole(prisma, { id, actor })
  if (!openEpisode(scope.episode)) throw unavailable()
  const alreadyStarted = scope.link.attemptId ? await prisma.compositeAssessmentAttempt.findUnique({
    where: { id: scope.link.attemptId }, select: { consentId: true },
  }) : null
  if (scope.link.attemptId && !alreadyStarted?.consentId) throw unavailable()
  await verifyMathSupportRoleConsent(prisma, scope.episode, scope.link, alreadyStarted?.consentId ?? undefined)
  return executeCommand({
    organizationId: scope.episode.schoolId, meta: { actorUserId: actor.userId, commandKey },
    payload: { operation: 'MATH_SUPPORT_START', assignmentId: id },
    work: async (tx, domainEventId) => {
      const { episode, link, snapshot } = await loadMathSupportRole(tx, { id, actor, lock: true })
      if (!openEpisode(episode)) throw unavailable()
      if (link.attemptId) {
        const attempt = await tx.compositeAssessmentAttempt.findUnique({ where: { id: link.attemptId } })
        if (!attempt || !attempt.consentId || attempt.userId !== actor.userId || attempt.publicationHash !== link.publicationHash) throw unavailable()
        await verifyMathSupportRoleConsent(tx, episode, link, attempt.consentId, true)
        return { attemptId: attempt.id, attemptEpoch: attempt.attemptEpoch, publicationHash: link.publicationHash }
      }
      assertMathSupportPilotAdmission(episode.schoolId, episode.band, snapshot.mathSupportManifestHash)
      assertMathSupportIntakeOpen(snapshot)
      const consent = await verifyMathSupportRoleConsent(tx, episode, link, undefined, true)
      if (link.role === 'STUDENT') {
        const current = await readMathSupportScalePins(tx, { schoolId: episode.schoolId, holderId: episode.responsibleActorId,
          pins: snapshot.reuseScalePins ?? {}, slots: snapshot.definition.roles.STUDENT }, { lock: true, withMaterials: false })
        const currentCognitive = await readMathSupportCognitivePins(tx, { schoolId: episode.schoolId, holderId: episode.responsibleActorId,
          pins: snapshot.reuseCognitivePins ?? {}, slots: snapshot.definition.roles.STUDENT }, { lock: true, withMaterials: false })
        if (!current.valid || !currentCognitive.valid) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_EXACT_SCHOOL_SOURCE_CHANGED')
      }
      const plan = await loadCompositePublicationPlan(link.publicationHash, publicTemplatesForDatabase(tx))
      if (plan.compositeId !== link.compositeId) throw conflict()
      const attempt = await startCompositeWholeV2Attempt(tx, { id: randomUUID(), compositeAssessmentId: link.compositeId, plan,
        participantKey: 'math-support:' + id, attemptNo: 1, userId: actor.userId, subjectUserId: episode.subjectStudentId,
        respondentUserId: actor.userId, respondentType: consent.respondentType, consentId: consent.id, receiptOnly: true })
      await tx.mathSupportRoleLink.update({ where: { id }, data: { attemptId: attempt.attemptId, status: 'STARTED' } })
      if (link.role === 'STUDENT' && episode.status === 'ASSIGNED') {
        await tx.mathSupportEpisode.update({ where: { id: episode.id }, data: { status: 'IN_PROGRESS', revision: { increment: 1 } } })
      }
      await appendAudit(tx, { organizationId: episode.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_ROLE_STARTED', targetType: 'MATH_SUPPORT_EPISODE', targetId: episode.id, payload: { assignmentId: id } })
      return { attemptId: attempt.attemptId, attemptEpoch: attempt.attemptEpoch, publicationHash: attempt.publicationHash }
    },
  })
}


export async function listOwnMathSupportWork(actor: Person) {
  const sourceRows = await prisma.mathSupportRoleLink.findMany({
    where: { respondentId: actor.userId, status: { in: ['INVITED', 'STARTED', 'FINAL'] } },
    select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30,
  })
  const assignments: Array<{ id: string; episodeId?: string; classContextId?: string; role: string; status: string; band: string; assignedAt: string; subjectLabel?: string }> =
    await listOwnMathSupportClassrooms(actor)
  for (const { id } of sourceRows) {
    try {
      const { episode, link } = await loadMathSupportRole(prisma, { id, actor })
      assignments.push({ id, episodeId: episode.id, role: link.role, status: link.status, band: episode.band,
        subjectLabel: await subjectLabel(episode, link.role), assignedAt: link.createdAt.toISOString() })
    } catch (error) {
      if (!(error instanceof MathSupportEpisodeError)) throw error
    }
  }
  assignments.sort((a, b) => b.assignedAt.localeCompare(a.assignedAt) || b.id.localeCompare(a.id))
  const guardianCases = []
  if (actor.role === 'PARENT' && actor.accountDomain === 'SCHOOL') {
    const relationships = await prisma.parentStudentRelationship.findMany({
      where: { parentUserId: actor.userId, status: 'ACTIVE', approvedAt: { lte: new Date() }, revokedAt: null },
      select: { studentUserId: true, student: { select: { username: true } } },
    })
    const names = new Map(relationships.map(row => [row.studentUserId, row.student.username]))
    if (names.size) {
      const episodes = await prisma.mathSupportEpisode.findMany({
        where: { subjectStudentId: { in: [...names.keys()] }, status: { in: ['ASSIGNED', 'IN_PROGRESS', 'REPORT_READY', 'FOLLOW_UP'] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30,
      })
      for (const episode of episodes) {
        try {
          const notice = await guardianScope(prisma, actor, episode)
          const accepted = Boolean(await readCurrentConsent(prisma, episode, actor.userId, notice))
          guardianCases.push({ episodeId: episode.id, studentName: names.get(episode.subjectStudentId), band: episode.band, accepted })
        } catch (error) {
          if (!(error instanceof MathSupportEpisodeError)) throw error
        }
      }
    }
  }
  return { assignments: assignments.slice(0, 30), guardianCases }
}
