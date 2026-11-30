import { randomUUID } from 'node:crypto'
import type { MathSupportAction, MathSupportEpisode, MathSupportRoleLink, Prisma } from '@prisma/client'
import type { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { decryptCompactField, encryptCompactField } from '../assessment-runtime/compact-field-codec'
import { appendAudit, executeCommand } from '../organization/service'
import {
  activeActionStatuses, maximumMathSupportActions, readMathSupportActionCard, ownerRoleSchema,
  type createMathSupportActionSchema, type mathSupportFollowupSchema, type updateMathSupportActionSchema, type MathSupportActionOwnerRole,
} from './action-materials'
import { assertEditor, MathSupportEpisodeError } from './episode.service'
import { loadMathSupportRole, verifyGuardianConsent, verifyMathSupportRoleConsent } from './role-assignment.service'
import { readMathSupportFrozenEpisode } from './role-publication'

type Tx = Prisma.TransactionClient
type Actor = Pick<AuthenticatedPrincipal, 'userId' | 'platformRole' | 'role' | 'accountDomain'>
type CreateAction = z.output<typeof createMathSupportActionSchema>
type UpdateAction = z.output<typeof updateMathSupportActionSchema>
type Followup = z.output<typeof mathSupportFollowupSchema>
type StoredFollowupNotes = Pick<Followup, 'whatHelped' | 'whatWasHard'> & { readers: string[] }

const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_ACTION_UNAVAILABLE')
const conflict = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_ACTION_REVISION_CONFLICT')
const openForActions = ['ASSIGNED', 'IN_PROGRESS', 'REPORT_READY', 'FOLLOW_UP']
const millisecondsPerDay = 86_400_000

async function readEpisode(tx: Tx, id: string, lock = false, historical = false) {
  if (lock) await tx.$queryRaw`SELECT id FROM math_support_episodes WHERE id = ${id} FOR UPDATE`
  const episode = await tx.mathSupportEpisode.findUnique({ where: { id } })
  if (!episode || (!openForActions.includes(episode.status)
    && !(historical && ['CANCELLED', 'CLOSED'].includes(episode.status)))) throw unavailable()
  return episode
}

function findRole(tx: Tx, episode: MathSupportEpisode, actor: Actor, role: string) {
  return tx.mathSupportRoleLink.findUnique({ where: {
    episodeId_role_respondentId: { episodeId: episode.id, respondentId: actor.userId, role },
  }, select: { id: true } })
}

async function linkedParticipant(tx: Tx, episode: MathSupportEpisode, actor: Actor, role: string) {
  const existing = await findRole(tx, episode, actor, role)
  if (!existing) throw unavailable()
  const { link } = await loadMathSupportRole(tx, { actor, id: existing.id })
  await verifyMathSupportRoleConsent(tx, episode, link)
  return link
}

async function actionParticipant(tx: Tx, episode: MathSupportEpisode, actor: Actor): Promise<{
  role: MathSupportActionOwnerRole; canDelegate: boolean; link?: MathSupportRoleLink
}> {
  if (actor.accountDomain !== 'SCHOOL') throw unavailable()
  if (actor.role === 'STUDENT' || actor.role === 'PARENT') {
    const link = await linkedParticipant(tx, episode, actor, actor.role)
    return { role: actor.role, canDelegate: false, link }
  }
  if (actor.role !== 'TEACHER' && actor.role !== 'ADMIN') throw unavailable()
  const access = await assertEditor(tx, actor, episode)
  if (access.explicitDenies.some(denied => denied === 'EDUCATION_ACCESS' || denied === 'HUISCHOOL_ACCESS')) throw unavailable()
  const canDelegate = access.orgRole === 'ORG_ADMIN' || episode.responsibleActorId === actor.userId
  if (canDelegate) {
    await verifyGuardianConsent(tx, episode, false)
    return { role: 'TEACHER', canDelegate }
  }
  const link = await linkedParticipant(tx, episode, actor, 'TEACHER_OBSERVER')
  return { role: 'TEACHER', canDelegate: false, link }
}

async function schoolActor(tx: Tx, id: string): Promise<Actor> {
  const person = await tx.user.findFirst({ where: { id, accountDomain: 'SCHOOL', isActive: true, isFrozen: false,
    mustChangePassword: false, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    select: { role: true, platformRole: true } })
  if (!person) throw unavailable()
  return { userId: id, accountDomain: 'SCHOOL', ...person }
}

async function validateParticipants(tx: Tx, episode: MathSupportEpisode, actor: Actor,
  input: { ownerRole: MathSupportActionOwnerRole; ownerId?: string; reviewerId?: string | null }) {
  const participant = await actionParticipant(tx, episode, actor)
  const ownerId = input.ownerId ?? (input.ownerRole === participant.role ? actor.userId
    : input.ownerRole === 'STUDENT' ? episode.subjectStudentId : input.ownerRole === 'TEACHER' ? episode.responsibleActorId : undefined)
  if (!ownerId || (ownerId !== actor.userId && !participant.canDelegate)) throw unavailable()
  const owner = ownerId === actor.userId ? participant : await actionParticipant(tx, episode, await schoolActor(tx, ownerId))
  if (owner.role !== input.ownerRole || input.reviewerId === ownerId) throw unavailable()
  const reviewerId = input.reviewerId ?? null
  if (reviewerId && reviewerId !== actor.userId) await actionParticipant(tx, episode, await schoolActor(tx, reviewerId))
  return { participant, ownerId, reviewerId }
}

function expiresAt(episode: MathSupportEpisode, from: Date) {
  return from.getTime() + readMathSupportFrozenEpisode(episode).retentionPolicy.retentionDays * millisecondsPerDay
}

async function checkEvidence(tx: Tx, episode: MathSupportEpisode, actor: Actor,
  refs: readonly string[], actorLink?: MathSupportRoleLink) {
  if (!refs.length) return
  let link = actorLink
  if (!link && (actor.role === 'TEACHER' || actor.role === 'ADMIN')) {
    try { link = await linkedParticipant(tx, episode, actor, 'TEACHER_OBSERVER') } catch (error) {
      if (!(error instanceof MathSupportEpisodeError)) throw error
    }
  }
  const invalid = () => new MathSupportEpisodeError(422, 'MATH_SUPPORT_ACTION_EVIDENCE_UNAVAILABLE')
  if (link?.status !== 'FINAL' || !link.attemptId || !link.sourceFinalEpoch || !link.sourceHash) throw invalid()
  const finalRef = link.attemptId + ':' + link.sourceFinalEpoch
  if (refs.some(id => id !== finalRef)) throw invalid()
  const attempt = await tx.compositeAssessmentAttempt.findUnique({ where: { id: link.attemptId }, select: { consentId: true } })
  if (!attempt?.consentId) throw invalid()
  await verifyMathSupportRoleConsent(tx, episode, link, attempt.consentId)
  const final = await tx.compositeAttemptFinal.findUnique({ where: {
    attemptId_attemptEpoch: { attemptId: link.attemptId, attemptEpoch: link.sourceFinalEpoch },
  }, select: { factsHash: true, organizationId: true, completedAt: true } })
  if (final?.factsHash !== link.sourceHash || final.organizationId !== episode.schoolId
    || expiresAt(episode, final.completedAt) <= Date.now()) throw invalid()
}

function dueDate(episode: MathSupportEpisode, value: string, createdAt = new Date()) {
  const dueAt = new Date(value)
  if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() > expiresAt(episode, createdAt) || dueAt.getTime() <= Date.now())
    throw new MathSupportEpisodeError(422, 'MATH_SUPPORT_ACTION_REVIEW_DATE_INVALID')
  return dueAt
}

async function assertActionCapacity(tx: Tx, episodeId: string, exclude?: string) {
  const count = await tx.mathSupportAction.count({ where: { episodeId, status: { in: activeActionStatuses },
    ...(exclude ? { id: { not: exclude } } : {}) } })
  if (count >= maximumMathSupportActions) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_ACTION_LIMIT')
}

function projectAction(action: MathSupportAction, episode: MathSupportEpisode, actor: Actor) {
  return {
    id: action.id, card: readMathSupportActionCard(action.actionKey, episode.band, action.actionVersion),
    ownerRole: action.ownerRole, status: action.status, revision: action.revision, dueAt: action.dueAt.toISOString(),
    canDecide: action.ownerId === actor.userId, canRevise: action.ownerId === actor.userId || action.proposerId === actor.userId,
    canReview: action.ownerId === actor.userId || action.reviewerId === actor.userId,
  }
}

function verifyActionScope(action: MathSupportAction | null, episode: MathSupportEpisode, actor: Actor) {
  if (!action || action.episodeId !== episode.id || expiresAt(episode, action.createdAt) <= Date.now()
    || ![action.ownerId, action.proposerId, action.reviewerId].includes(actor.userId)) throw unavailable()
  return action
}

async function readAction(actor: Actor, id: string) {
  const row = await prisma.mathSupportAction.findUnique({ where: { id } })
  if (!row || ![row.ownerId, row.proposerId, row.reviewerId].includes(actor.userId)) throw unavailable()
  const episode = await readEpisode(prisma, row.episodeId)
  await actionParticipant(prisma, episode, actor)
  return { action: verifyActionScope(row, episode, actor), episode }
}

function actionAudit(tx: Tx, input: { episode: MathSupportEpisode; actor: Actor; domainEventId: string;
  action: MathSupportAction; event: string; previous?: MathSupportAction }) {
  const { episode, actor, domainEventId, action, event, previous } = input
  return appendAudit(tx, { organizationId: episode.schoolId, actorUserId: actor.userId, domainEventId,
    action: event, targetType: 'MATH_SUPPORT_ACTION', targetId: action.id,
    payload: { episodeId: episode.id, actionKey: action.actionKey, actionVersion: action.actionVersion, revision: action.revision,
      ownerRole: action.ownerRole, status: action.status, dueAt: action.dueAt.toISOString(),
      priorRevision: previous?.revision ?? null, priorActionKey: previous?.actionKey ?? null,
      priorOwnerId: previous?.ownerId ?? null, priorDueAt: previous?.dueAt.toISOString() ?? null },
  })
}

export async function createMathSupportAction(input: { actor: Actor; episodeId: string; commandKey: string; revision: number; request: CreateAction }) {
  const { actor, episodeId, commandKey, revision, request } = input
  const prior = await readEpisode(prisma, episodeId)
  await actionParticipant(prisma, prior, actor)
  return executeCommand({ organizationId: prior.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_ACTION_CREATE', episodeId, revision, request },
    work: async (tx, domainEventId) => {
      const episode = await readEpisode(tx, episodeId, true)
      if (episode.revision !== revision) throw conflict()
      const { participant, ownerId, reviewerId } = await validateParticipants(tx, episode, actor, request)
      const card = readMathSupportActionCard(request.actionKey, episode.band)
      if (!card.ownerRoles.includes(request.ownerRole)) throw unavailable()
      await checkEvidence(tx, episode, actor, request.evidenceRefs, participant.link)
      await assertActionCapacity(tx, episode.id)
      const action = await tx.mathSupportAction.create({ data: {
        id: randomUUID(), episodeId, actionKey: card.key, actionVersion: card.version, sourceEvidenceRefs: request.evidenceRefs,
        proposerId: actor.userId, ownerRole: request.ownerRole, ownerId, reviewerId, dueAt: dueDate(episode, request.dueAt),
      } })
      if (episode.status === 'REPORT_READY') await tx.mathSupportEpisode.update({ where: { id: episode.id },
        data: { status: 'FOLLOW_UP', revision: { increment: 1 } } })
      await actionAudit(tx, { episode, actor, domainEventId, action, event: 'MATH_SUPPORT_ACTION_PROPOSED' })
      return projectAction(action, episode, actor)
    },
  })
}

const allowedTransitions: Record<string, readonly string[]> = {
  PROPOSED: ['ACCEPTED', 'DECLINED', 'CANCELLED'],
  ACCEPTED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['CANCELLED'],
}

export async function updateMathSupportAction(input: { actor: Actor; id: string; commandKey: string; request: UpdateAction }) {
  const { actor, id, request, commandKey } = input
  const initial = await readAction(actor, id)
  return executeCommand({ organizationId: initial.episode.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_ACTION_UPDATE', id, request },
    work: async (tx, domainEventId) => {
      const episode = await readEpisode(tx, initial.episode.id, true)
      const participant = await actionParticipant(tx, episode, actor)
      const prior = verifyActionScope(await tx.mathSupportAction.findUnique({ where: { id } }), episode, actor)
      if (prior.revision !== request.revision) throw conflict()
      const canRevise = prior.proposerId === actor.userId || prior.ownerId === actor.userId
      let changes: Prisma.MathSupportActionUncheckedUpdateInput
      if ('status' in request) {
        const { status } = request
        if (!(allowedTransitions[prior.status] ?? []).includes(status)) throw conflict()
        if (prior.ownerId !== actor.userId && !(status === 'CANCELLED' && canRevise)) throw unavailable()
        changes = { status, acceptedBy: status === 'ACCEPTED' ? actor.userId : prior.acceptedBy }
      } else {
        if (!canRevise || ['DECLINED', 'CANCELLED'].includes(prior.status)) throw unavailable()
        const ownerRole = request.ownerRole ?? ownerRoleSchema.parse(prior.ownerRole)
        const ownerId = request.ownerId ?? prior.ownerId
        const reviewerId = request.reviewerId === undefined ? prior.reviewerId : request.reviewerId
        if (ownerId !== prior.ownerId || ownerRole !== prior.ownerRole || reviewerId !== prior.reviewerId) {
          if (ownerId !== prior.ownerId && !participant.canDelegate) throw unavailable()
          await validateParticipants(tx, episode, actor, { ownerRole, ownerId, reviewerId })
        }
        const card = readMathSupportActionCard(request.actionKey ?? prior.actionKey, episode.band,
          request.actionKey === undefined ? prior.actionVersion : undefined)
        if (!card.ownerRoles.includes(ownerRole)) throw unavailable()
        await assertActionCapacity(tx, episode.id, id)
        changes = { ownerId, ownerRole, reviewerId, actionKey: card.key, actionVersion: card.version,
          dueAt: request.dueAt ? dueDate(episode, request.dueAt, prior.createdAt) : prior.dueAt,
          sourceEvidenceRefs: card.key === prior.actionKey ? prior.sourceEvidenceRefs as Prisma.InputJsonValue : [],
          status: 'PROPOSED', acceptedBy: null }
      }
      const action = await tx.mathSupportAction.update({ where: { id }, data: { ...changes, revision: { increment: 1 } } })
      await actionAudit(tx, { episode, actor, domainEventId, action, event: 'MATH_SUPPORT_ACTION_UPDATED', previous: prior })
      return projectAction(action, episode, actor)
    },
  })
}

export async function recordMathSupportFollowup(input: {
  actor: Actor; id: string; commandKey: string; revision: number; request: Followup
}) {
  const { actor, id, commandKey, request, revision } = input
  const initial = await readAction(actor, id)
  return executeCommand({ organizationId: initial.episode.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_ACTION_REVIEW', id, revision, request },
    work: async (tx, domainEventId) => {
      const episode = await readEpisode(tx, initial.episode.id, true)
      await actionParticipant(tx, episode, actor)
      const prior = verifyActionScope(await tx.mathSupportAction.findUnique({ where: { id } }), episode, actor)
      if (prior.ownerId !== actor.userId && prior.reviewerId !== actor.userId) throw unavailable()
      if (prior.revision !== revision || !['ACCEPTED', 'IN_PROGRESS'].includes(prior.status)) throw conflict()
      const { doneCount, nextChoice, whatHelped, whatWasHard } = request
      const readers = prior.reviewerId ? [prior.ownerId, prior.reviewerId] : [prior.ownerId]
      const notes: StoredFollowupNotes = { whatHelped, whatWasHard, readers }
      const followup = await tx.mathSupportFollowUp.create({ data: {
        id: randomUUID(), actionId: id, actionRevision: prior.revision, authorId: actor.userId, doneCount, nextChoice,
        notesCipher: encryptCompactField(notes, 4_096), idempotencyKey: commandKey,
      } })
      const action = await tx.mathSupportAction.update({ where: { id }, data: { status: 'REVIEWED', revision: { increment: 1 } } })
      await actionAudit(tx, { episode, actor, domainEventId, action, event: 'MATH_SUPPORT_ACTION_REVIEWED', previous: prior })
      return { id: followup.id, recordedAt: followup.recordedAt.toISOString(), action: projectAction(action, episode, actor) }
    },
  })
}

export async function readMathSupportActions(actor: Actor, episodeId: string) {
  const episode = await readEpisode(prisma, episodeId, false, true)
  const canWrite = openForActions.includes(episode.status)
  await actionParticipant(prisma, episode, actor)
  const rows = await prisma.mathSupportAction.findMany({
    where: { episodeId, OR: [{ proposerId: actor.userId }, { ownerId: actor.userId }, { reviewerId: actor.userId }] },
    include: { followUps: { orderBy: { recordedAt: 'asc' } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  const actions = rows.filter(row => expiresAt(episode, row.createdAt) > Date.now()).map(row => {
    const action = projectAction(row, episode, actor)
    const followups = action.canReview ? row.followUps.flatMap(item => {
      const { readers, ...notes } = decryptCompactField<StoredFollowupNotes>(item.notesCipher, 4_096)
      return readers.includes(actor.userId) ? [{
        id: item.id, revision: item.actionRevision, doneCount: item.doneCount, nextChoice: item.nextChoice,
        recordedAt: item.recordedAt.toISOString(), ...notes,
      }] : []
    }) : []
    return { ...action, followups, canDecide: canWrite && action.canDecide, canRevise: canWrite && action.canRevise,
      canReview: canWrite && action.canReview }
  })
  return { episodeRevision: episode.revision, actions, canWrite }
}
