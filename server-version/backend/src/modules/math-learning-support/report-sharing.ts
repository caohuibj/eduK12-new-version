import type { MathSupportEpisode, MathSupportRoleLink, Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { createAttemptConsent } from '../assessment-identity/identity'
import { canonicalHash } from '../assessment-runtime/canonical'
import { appendAudit, executeCommand } from '../organization/service'
import { MathSupportEpisodeError } from './episode.service'
import {
  authorizeMathSupportGuardianSharing, loadMathSupportRole, verifyGuardianConsent, verifyMathSupportRoleConsent,
} from './role-assignment.service'
import { readMathSupportFrozenEpisode } from './role-publication'

type Db = Prisma.TransactionClient
const version = 'math-support-case-sharing-v1'
export const mathSupportCaseSharingPurpose = (episodeId: string) => 'math-support:case-sharing:' + episodeId + ':'
const sharingKind = z.enum(['STUDENT_TASKS', 'STUDENT_EXPERIENCE', 'PARENT_OBSERVATION'])
type ShareKind = z.infer<typeof sharingKind>
const guid = z.string().guid()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const mathSupportReportSharingSchema = z.object({
  kind: sharingKind, sourceAssignmentId: guid, recipientAssignmentId: guid,
  disclosureHash: digest, allowed: z.boolean(),
}).strict()
type Target = Pick<z.output<typeof mathSupportReportSharingSchema>, 'kind' | 'sourceAssignmentId' | 'recipientAssignmentId'>
const denied = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_REPORT_SHARING_UNAVAILABLE')

function noticeFor(episode: MathSupportEpisode, target: Target) {
  const text = {
    STUDENT_TASKS: '仅分享这次数学任务的已获准学习记录，包括完成范围和描述性结果。',
    STUDENT_EXPERIENCE: '仅向负责教师分享这次已允许披露的学生学习体验维度。',
    PARENT_OBSERVATION: '仅向负责教师分享这次看到的学生行为及观察机会。',
  }[target.kind]
  const key = canonicalHash({ version, episodeId: episode.id, ...target })
  const disclosureHash = canonicalHash({ version, key, snapshotHash: readMathSupportFrozenEpisode(episode).snapshotHash, text })
  return { text, disclosureHash, purpose: mathSupportCaseSharingPurpose(episode.id) + key,
    visibilityScope: 'math-support:' + episode.schoolId + ':' + disclosureHash }
}

function linkTargets(episode: MathSupportEpisode, links: readonly MathSupportRoleLink[]) {
  const student = links.find(link => link.role === 'STUDENT' && link.respondentId === episode.subjectStudentId)
  const teacher = links.find(link => link.role === 'TEACHER_OBSERVER' && link.respondentId === episode.responsibleActorId)
  const parents = links.filter(link => link.role === 'PARENT')
  const rows: Target[] = []
  if (student) {
    for (const recipient of parents) rows.push({ kind: 'STUDENT_TASKS', sourceAssignmentId: student.id, recipientAssignmentId: recipient.id })
    if (teacher) rows.push({ kind: 'STUDENT_TASKS', sourceAssignmentId: student.id, recipientAssignmentId: teacher.id },
      { kind: 'STUDENT_EXPERIENCE', sourceAssignmentId: student.id, recipientAssignmentId: teacher.id })
  }
  if (teacher) for (const parent of parents)
    rows.push({ kind: 'PARENT_OBSERVATION', sourceAssignmentId: parent.id, recipientAssignmentId: teacher.id })
  return rows
}

function matchesTarget(left: Target, right: Target) {
  return left.kind === right.kind && left.sourceAssignmentId === right.sourceAssignmentId && left.recipientAssignmentId === right.recipientAssignmentId
}

async function scopeFor(db: Db, id: string, actor: AuthenticatedPrincipal, lock = false) {
  if (actor.accountDomain !== 'SCHOOL' || !['STUDENT', 'PARENT'].includes(actor.role)) throw denied()
  if (lock) await db.$queryRaw`SELECT id FROM math_support_episodes WHERE id = ${id} FOR UPDATE`
  const episode = await db.mathSupportEpisode.findUnique({ where: { id } })
  if (!episode?.snapshotHash || !['ASSIGNED', 'IN_PROGRESS', 'REPORT_READY', 'FOLLOW_UP', 'CLOSED'].includes(episode.status)) throw denied()
  const links = await db.mathSupportRoleLink.findMany({ where: { episodeId: id, status: { in: ['INVITED', 'STARTED', 'FINAL'] } } })
  const own = links.find(link => link.respondentId === actor.userId && link.role === actor.role)
  let canApproveStudent = actor.role === 'STUDENT'
  let canShareObservation = false
  if (actor.role === 'STUDENT') {
    if (!own || actor.userId !== episode.subjectStudentId) throw denied()
    await loadMathSupportRole(db, { id: own.id, actor })
    await verifyMathSupportRoleConsent(db, episode, own)
  } else {
    try {
      await authorizeMathSupportGuardianSharing(db, actor, episode)
      canApproveStudent = true
    } catch (error) {
      if (!(error instanceof MathSupportEpisodeError) || ![404, 409].includes(error.statusCode)) throw error
    }
    if (own) {
      await loadMathSupportRole(db, { id: own.id, actor })
      try {
        await verifyMathSupportRoleConsent(db, episode, own)
        canShareObservation = true
      } catch (error) {
        if (!(error instanceof MathSupportEpisodeError) || ![404, 409].includes(error.statusCode)) throw error
      }
    }
    if (!canApproveStudent && !canShareObservation) throw denied()
  }
  const targets = linkTargets(episode, links).filter(target => {
    if (target.kind === 'PARENT_OBSERVATION') return canShareObservation && target.sourceAssignmentId === own?.id
    return canApproveStudent && (actor.role === 'STUDENT' || target.recipientAssignmentId === own?.id
      || links.find(link => link.id === target.recipientAssignmentId)?.role === 'TEACHER_OBSERVER')
  })
  return { episode, links, targets }
}

function consentWhere(episode: MathSupportEpisode, target: Target): Prisma.AssessmentAttemptConsentWhereInput {
  const notice = noticeFor(episode, target)
  return {
    subjectUserId: episode.subjectStudentId, consentVersion: version, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
    acceptedAt: { lte: new Date() }, revokedAt: null, supersedingConsent: null,
    OR: [{ priorConsentId: null }, { priorConsent: { revokedAt: null } }],
  }
}

export async function listMathSupportCaseSharing(actor: AuthenticatedPrincipal, episodeId: string) {
  const { episode, links, targets } = await scopeFor(prisma, episodeId, actor)
  return { options: await Promise.all(targets.map(async target => {
    const recipient = links.find(link => link.id === target.recipientAssignmentId)!
    const respondent = await prisma.user.findUnique({ where: { id: recipient.respondentId }, select: { username: true } })
    const own = await prisma.assessmentAttemptConsent.findFirst({
      where: { ...consentWhere(episode, target), respondentUserId: actor.userId }, select: { id: true },
    })
    return { ...target, ...noticeFor(episode, target), recipientLabel: respondent?.username ?? '受邀参与者',
      recipientRole: recipient.role, allowed: Boolean(own), approvalNeeded: target.kind !== 'PARENT_OBSERVATION' }
  })) }
}

export async function updateMathSupportCaseSharing(input: {
  actor: AuthenticatedPrincipal; episodeId: string; commandKey: string; request: z.output<typeof mathSupportReportSharingSchema>
}) {
  const { actor, episodeId, commandKey, request } = input
  const initial = await scopeFor(prisma, episodeId, actor)
  return executeCommand({ organizationId: initial.episode.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_CASE_SHARING_CHANGED', episodeId, request },
    work: async (tx, domainEventId) => {
      const { episode, targets } = await scopeFor(tx, episodeId, actor, true)
      const target = targets.find(option => matchesTarget(option, request))
      if (!target) throw denied()
      const notice = noticeFor(episode, target)
      if (notice.disclosureHash !== request.disclosureHash) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
      const where = { ...consentWhere(episode, target), respondentUserId: actor.userId }
      const prior = await tx.assessmentAttemptConsent.findFirst({ where, select: { id: true } })
      if (Boolean(prior) === request.allowed) return { allowed: request.allowed }
      if (request.allowed) {
        const respondentType = actor.role === 'STUDENT' ? 'SELF' : 'PARENT'
        const receipt = createAttemptConsent({ consentVersion: version, subjectUserId: episode.subjectStudentId,
          respondentUserId: actor.userId, respondentType, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
        })
        await tx.assessmentAttemptConsent.create({ data: {
          id: receipt.consentId, consentVersion: version, subjectUserId: receipt.subjectUserId, respondentUserId: receipt.respondentUserId,
          respondentType, purpose: receipt.purpose, visibilityScope: receipt.visibilityScope, consentHash: receipt.consentHash,
          acceptedAt: new Date(receipt.acceptedAt!), shareTargetsJson: [target.kind],
        } })
      } else {
        await tx.assessmentAttemptConsent.updateMany({ where, data: { revokedAt: new Date() } })
      }
      await appendAudit(tx, { organizationId: episode.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_CASE_SHARING_CHANGED', targetType: 'MATH_SUPPORT_EPISODE', targetId: episodeId,
        payload: { target, allowed: request.allowed, disclosureHash: notice.disclosureHash },
      })
      const { refreshMathSupportCaseRecipient } = await import('./case-report-revisions')
      await refreshMathSupportCaseRecipient(tx, episode.id, target.recipientAssignmentId)
      return { allowed: request.allowed }
    },
  })
}

export async function readActiveMathSupportCaseShares(db: Db, episode: MathSupportEpisode, recipient: MathSupportRoleLink) {
  if (recipient.role === 'STUDENT') return []
  const sources = await db.mathSupportRoleLink.findMany({ where: { episodeId: episode.id, status: 'FINAL' } })
  const links = sources.some(source => source.id === recipient.id) ? sources : [...sources, recipient]
  const targets = linkTargets(episode, links).filter(target => target.recipientAssignmentId === recipient.id)
  const allowed: Array<{ kind: ShareKind; source: MathSupportRoleLink; approvalHash: string }> = []
  for (const target of targets) {
    const source = sources.find(row => row.id === target.sourceAssignmentId)
    if (!source?.attemptId || !source.sourceFinalEpoch || !source.sourceHash) continue
    const records = await db.assessmentAttemptConsent.findMany({ where: consentWhere(episode, target),
      select: { id: true, respondentType: true, respondentUserId: true, shareTargetsJson: true },
    })
    const compatible = records.filter(row => Array.isArray(row.shareTargetsJson) && row.shareTargetsJson.includes(target.kind))
    const direct = compatible.find(row => row.respondentUserId === source.respondentId
      && row.respondentType === (source.role === 'STUDENT' ? 'SELF' : 'PARENT'))
    if (!direct) continue
    const guardians = compatible.filter(row => row.respondentType === 'PARENT' && row.respondentUserId)
    try {
      if (source.role === 'STUDENT') {
        const eligible = guardians.flatMap(row => row.respondentUserId ? [row.respondentUserId] : [])
        await verifyGuardianConsent(db, episode, false, eligible)
      }
      const principal = { userId: source.respondentId, accountDomain: 'SCHOOL' as const, platformRole: 'STANDARD' as const,
        role: source.role === 'STUDENT' ? 'STUDENT' as const : 'PARENT' as const }
      await loadMathSupportRole(db, { id: source.id, actor: principal })
      await verifyMathSupportRoleConsent(db, episode, source)
    } catch (error) {
      if (error instanceof MathSupportEpisodeError && [404, 409].includes(error.statusCode)) continue
      throw error
    }
    allowed.push({ kind: target.kind, source, approvalHash: canonicalHash([direct.id, ...guardians.map(row => row.id).sort()]) })
  }
  return allowed.sort((left, right) => left.source.id.localeCompare(right.source.id) || left.kind.localeCompare(right.kind))
}
