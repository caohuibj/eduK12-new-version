import { randomUUID } from 'node:crypto'
import type { MathSupportCaseReportRevision, MathSupportRoleLink, Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { canonicalHash } from '../assessment-runtime/canonical'
import { decryptCompactField, encryptCompactField } from '../assessment-runtime/compact-field-codec'
import reportRules from './materials/report_rules.json'
import { getMathCoreType } from './core-identity'
import { MathSupportEpisodeError } from './episode.service'
import { readMathSupportFrozenEpisode } from './role-publication'
import type { MathSupportCard, MathSupportSource, StoredMathSupportReport } from './report-payload'
import { mathSupportCaseSharingPurpose, readActiveMathSupportCaseShares } from './report-sharing'
import { readOwnMathSupportEpisodeReport } from './student-report.service'

const sharingKind = z.enum(['STUDENT_TASKS', 'STUDENT_EXPERIENCE', 'PARENT_OBSERVATION'])
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const sourceBinding = z.object({ kind: sharingKind, assignmentId: z.string().guid(), finalHash: digest, approvalHash: digest }).strict()
const sourceBindingSet = z.array(sourceBinding).max(8)
type SourceBinding = z.infer<typeof sourceBinding>
type Report = StoredMathSupportReport['report']
type RecordBody = { generatedAt: string; ruleVersion: string; report: Report }
type Audience = 'STUDENT' | 'PARENT' | 'TEACHER_CASE'
type Reader = Pick<AuthenticatedPrincipal, 'userId' | 'accountDomain' | 'platformRole' | 'role'>
type Request = { actor: Reader; episodeId: string; audience: Audience; revision?: number }
const denied = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_REPORT_UNAVAILABLE')

function sourcesFor(card: MathSupportCard, report: Report) {
  return card.sourceRefIndices.flatMap(index => report.sourceRefs[index] ? [report.sourceRefs[index]] : [])
}

function approvedMathTask(source: MathSupportSource) {
  const tool = source.toolIdentity as { family?: string; toolKey?: string; engineVersion?: string; scoringVersion?: string }
  return tool.family === 'COGNITIVE' && typeof tool.toolKey === 'string' && typeof tool.engineVersion === 'string'
    && typeof tool.scoringVersion === 'string' && Boolean(getMathCoreType(tool.toolKey, tool.engineVersion, tool.scoringVersion))
}

function allowsCard(kind: SourceBinding['kind'], card: MathSupportCard, report: Report) {
  const refs = sourcesFor(card, report)
  if (!refs.length || refs.length !== card.sourceRefIndices.length) return false
  if (kind === 'STUDENT_TASKS') return card.type === 'task' && refs.every(approvedMathTask)
  if (kind === 'PARENT_OBSERVATION') return card.type === 'observer'
  return card.type === 'self' && refs.every(source => {
    const identity = source.toolIdentity as { toolKey?: string; sourceCommitment?: string | null }
    return typeof identity.toolKey === 'string' && identity.toolKey.startsWith('math_student_') && identity.sourceCommitment === null
  })
}

function projectStoredRevision(row: MathSupportCaseReportRevision, current: readonly SourceBinding[], audience: string, now: Date) {
  const required = sourceBindingSet.safeParse(row.sourceBindings)
  if (!required.success || row.audience !== audience || row.expiresAt <= now
    || required.data.some(source => !current.some(active => canonicalHash(active) === canonicalHash(source))))
    throw denied()
  const body = decryptCompactField<RecordBody>(row.reportCipher)
  if (body.report.revision !== row.revision || body.report.audience !== row.audience
    || body.generatedAt !== row.generatedAt.toISOString() || canonicalHash(body) !== row.bodyHash) throw denied()
  return body
}

export async function readMathSupportReport(input: Request) {
  const { episodeId, audience, revision } = input
  if (audience === 'STUDENT' || revision === 1) return readOwnMathSupportEpisodeReport(input)

  const initial = await readOwnMathSupportEpisodeReport({ ...input, revision: undefined })
  if (initial.status !== 'READY') {
    if (revision) throw denied()
    return initial
  }
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM math_support_episodes WHERE id = ${episodeId} FOR UPDATE`
    return reviseCaseReport(tx, input)
  }, { timeout: 15_000 })
}

// The caller holds the episode lock both on report reads and when admitting a new source.
async function reviseCaseReport(tx: Prisma.TransactionClient, input: Request) {
  const { actor, episodeId, audience, revision } = input
  const base = await readOwnMathSupportEpisodeReport({ ...input, revision: 1 }, tx)
  if (base.status !== 'READY') throw denied()
  const episode = await tx.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  const recipient = await tx.mathSupportRoleLink.findUnique({ where: { episodeId_role_respondentId: {
    episodeId, role: audience === 'PARENT' ? 'PARENT' : 'TEACHER_OBSERVER', respondentId: actor.userId,
  } } })
  if (!episode || !recipient?.sourceHash || !recipient.attemptId || !recipient.sourceFinalEpoch) throw denied()
  const now = new Date()
  const retainedFor = readMathSupportFrozenEpisode(episode).retentionPolicy.retentionDays * 86_400_000
  let expiresAt = new Date(Date.parse(base.generatedAt) + retainedFor)
  const shares = await readActiveMathSupportCaseShares(tx, episode, recipient)
  const bindings: SourceBinding[] = []
  const cards: MathSupportCard[] = [...base.report.cards]
  const sourceRefs: MathSupportSource[] = [...base.report.sourceRefs]
  const differenceRule = reportRules.rules.find(rule => rule.id === 'RF07')
  const observationDimensions = ['attempt', 'help', 'strategy']
  const ownObservations = new Map<string, MathSupportCard>(base.report.cards.flatMap(card => card.type === 'observer' && card.observationDimension
    && card.metric?.value !== null && typeof card.metric?.value === 'number' ? [[card.observationDimension, card]] : []))
  for (const share of shares) {
    const sourceActor = {
      userId: share.source.respondentId, accountDomain: 'SCHOOL', platformRole: 'STANDARD',
      role: share.source.role === 'STUDENT' ? 'STUDENT' : 'PARENT',
    } satisfies Reader
    let disclosed
    try {
      disclosed = await readOwnMathSupportEpisodeReport({ actor: sourceActor, episodeId,
        audience: sourceActor.role === 'STUDENT' ? 'STUDENT' : 'PARENT', revision: 1 }, tx)
    } catch (error) {
      if (error instanceof MathSupportEpisodeError && [404, 409].includes(error.statusCode)) continue
      throw error
    }
    if (disclosed.status !== 'READY') continue
    const eligible = disclosed.report.cards.filter(card => allowsCard(share.kind, card, disclosed.report))
    if (!eligible.length) continue
    bindings.push({ kind: share.kind, assignmentId: share.source.id, finalHash: share.source.sourceHash!, approvalHash: share.approvalHash })
    expiresAt = new Date(Math.min(expiresAt.getTime(), Date.parse(disclosed.generatedAt) + retainedFor))
    const label = { STUDENT_TASKS: '学生任务记录', STUDENT_EXPERIENCE: '学生自评', PARENT_OBSERVATION: '家庭观察' }[share.kind]
    let differed: number[] | undefined
    for (const card of eligible) {
      const indices = sourcesFor(card, disclosed.report).map(ref => {
        const existing = sourceRefs.findIndex(prior => canonicalHash(prior) === canonicalHash(ref))
        return existing >= 0 ? existing : sourceRefs.push(ref) - 1
      })
      cards.push({ ...card, text: label + ' · ' + card.text, sourceRefIndices: indices })
      if (!differed && share.kind === 'PARENT_OBSERVATION' && card.observationDimension && observationDimensions.includes(card.observationDimension)) {
        const teacher = ownObservations.get(card.observationDimension)
        if (typeof teacher?.metric?.value === 'number' && typeof card.metric?.value === 'number'
          && Math.abs(teacher.metric.value - card.metric.value) >= 1)
          differed = [...new Set([...teacher.sourceRefIndices, ...indices])]
      }
    }
    if (differed && differenceRule) cards.push({ type: 'observer', text: differenceRule.longText, sourceRefIndices: differed })
  }
  const where = { recipientAssignmentId: recipient.id }
  const latest = await tx.mathSupportCaseReportRevision.findFirst({ where, orderBy: [{ revision: 'desc' }] })
  if (revision !== undefined) {
    const requested = latest?.revision === revision ? latest : await tx.mathSupportCaseReportRevision.findFirst({ where: { ...where, revision } })
    if (!requested) throw denied()
    return { ...base, ...projectStoredRevision(requested, bindings, audience, now), ownEvidenceRefs: base.report.sourceRefs.map(ref => ref.finalId) }
  }
  if (!bindings.length && !latest) return base
  if (expiresAt <= now) throw denied()
  const setHash = canonicalHash({ base: recipient.sourceHash, ruleVersion: reportRules.version, bindings })
  if (latest?.sourceSetHash === setHash)
    return { ...base, ...projectStoredRevision(latest, bindings, audience, now), ownEvidenceRefs: base.report.sourceRefs.map(ref => ref.finalId) }
  const next = (latest?.revision ?? 1) + 1
  const body: RecordBody = { generatedAt: now.toISOString(), ruleVersion: reportRules.version, report: { ...base.report, revision: next, cards, sourceRefs } }
  await tx.mathSupportCaseReportRevision.create({ data: {
    ...where, id: randomUUID(), audience, revision: next, bodyHash: canonicalHash(body), sourceSetHash: setHash,
    sourceBindings: bindings as Prisma.InputJsonValue, reportCipher: encryptCompactField(body), generatedAt: now, expiresAt,
  } })
  return { ...base, ...body, ownEvidenceRefs: base.report.sourceRefs.map(ref => ref.finalId) }
}

export async function refreshMathSupportCaseRecipient(tx: Prisma.TransactionClient, episodeId: string, recipientId: string) {
  const link = await tx.mathSupportRoleLink.findUnique({ where: { id: recipientId } })
  if (!link || link.episodeId !== episodeId || link.status !== 'FINAL' || !['PARENT', 'TEACHER_OBSERVER'].includes(link.role)) return
  const audience = link.role === 'PARENT' ? 'PARENT' : 'TEACHER_CASE'
  const user = await tx.user.findUnique({ where: { id: link.respondentId },
    select: { role: true, accountDomain: true, platformRole: true } })
  if (user?.accountDomain !== 'SCHOOL') return
  try {
    await reviseCaseReport(tx, { actor: { userId: link.respondentId, accountDomain: 'SCHOOL',
      role: user.role, platformRole: user.platformRole }, audience, episodeId })
  } catch (error) {
    if (!(error instanceof MathSupportEpisodeError) || ![404, 409].includes(error.statusCode)) throw error
  }
}

export async function refreshMathSupportCaseReportsAfterFinal(tx: Prisma.TransactionClient, episode: { id: string; subjectStudentId: string },
  completed: Pick<MathSupportRoleLink, 'id' | 'role'>) {
  const hasSharing = await tx.assessmentAttemptConsent.findFirst({ where: {
    subjectUserId: episode.subjectStudentId, purpose: { startsWith: mathSupportCaseSharingPurpose(episode.id) },
    revokedAt: null,
  }, select: { id: true } })
  if (!hasSharing) return
  const affected = await tx.mathSupportRoleLink.findMany({ where: { episodeId: episode.id, status: 'FINAL',
    ...(completed.role === 'STUDENT' ? { role: { in: ['PARENT', 'TEACHER_OBSERVER'] } }
      : completed.role === 'PARENT' ? { OR: [{ id: completed.id }, { role: 'TEACHER_OBSERVER' }] }
        : { id: completed.id }),
  }, select: { id: true } })
  for (const recipient of affected) await refreshMathSupportCaseRecipient(tx, episode.id, recipient.id)
}
