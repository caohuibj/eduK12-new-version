import type { MathSupportEpisode, Prisma } from '@prisma/client'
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

type Tx = Prisma.TransactionClient
const consentVersion = 'math-support-class-sharing-v1'
export const mathSupportClassSharingSchema = z.object({
  allowed: z.boolean(), disclosureHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict()

function classSharingNotice(episode: MathSupportEpisode) {
  const snapshot = readMathSupportFrozenEpisode(episode)
  const text = '允许将本档案完成的数学表现任务纳入任课教师的班级汇总。汇总只呈现达到人数门槛的同类学习记录。教师看不到姓名、个人分数或逐题答案。'
  const disclosureHash = canonicalHash({ consentVersion, snapshotHash: snapshot.snapshotHash, classId: episode.classId, text })
  return { text, disclosureHash, purpose: 'math-support:class-sharing:' + episode.id,
    visibilityScope: 'math-support:' + episode.schoolId + ':' + disclosureHash }
}

function currentSharingWhere(episode: MathSupportEpisode): Prisma.AssessmentAttemptConsentWhereInput {
  const notice = classSharingNotice(episode)
  return { subjectUserId: episode.subjectStudentId, consentVersion, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
    acceptedAt: { lte: new Date() }, revokedAt: null, supersedingConsent: null }
}

async function authorizeShare(tx: Tx, episode: MathSupportEpisode, actor: AuthenticatedPrincipal) {
  if (actor.role === 'PARENT') {
    await authorizeMathSupportGuardianSharing(tx, actor, episode)
    return 'PARENT'
  }
  if (actor.role !== 'STUDENT' || actor.userId !== episode.subjectStudentId) {
    throw new MathSupportEpisodeError(404, 'MATH_SUPPORT_CLASS_SHARING_UNAVAILABLE')
  }
  const own = await tx.mathSupportRoleLink.findFirst({ where: { episodeId: episode.id, role: 'STUDENT',
    respondentId: actor.userId }, select: { id: true } })
  if (!own) throw new MathSupportEpisodeError(404, 'MATH_SUPPORT_CLASS_SHARING_UNAVAILABLE')
  const { link } = await loadMathSupportRole(tx, { id: own.id, actor })
  await verifyMathSupportRoleConsent(tx, episode, link)
  return 'SELF'
}

async function currentEpisode(tx: Tx, id: string, lock = false) {
  if (lock) await tx.$queryRaw`SELECT id FROM math_support_episodes WHERE id = ${id} FOR UPDATE`
  const episode = await tx.mathSupportEpisode.findUnique({ where: { id } })
  if (!episode || episode.status === 'CANCELLED' || episode.retestUse === 'PRACTICE') throw new MathSupportEpisodeError(404, 'MATH_SUPPORT_CLASS_SHARING_UNAVAILABLE')
  return episode
}

export async function readMathSupportClassSharing(actor: AuthenticatedPrincipal, id: string) {
  const episode = await currentEpisode(prisma, id)
  const respondentType = await authorizeShare(prisma, episode, actor)
  const notice = classSharingNotice(episode)
  const allowed = Boolean(await prisma.assessmentAttemptConsent.findFirst({
    where: { ...currentSharingWhere(episode), respondentUserId: actor.userId, respondentType }, select: { id: true },
  }))
  return { disclosureHash: notice.disclosureHash, text: notice.text, allowed }
}

export async function updateMathSupportClassSharing(input: {
  actor: AuthenticatedPrincipal; id: string; commandKey: string; request: z.output<typeof mathSupportClassSharingSchema>
}) {
  const { actor, id, commandKey, request } = input
  const initial = await currentEpisode(prisma, id)
  await authorizeShare(prisma, initial, actor)
  return executeCommand({ organizationId: initial.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_CLASS_SHARING', id, request },
    work: async (tx, domainEventId) => {
      const episode = await currentEpisode(tx, id, true)
      const respondentType = await authorizeShare(tx, episode, actor)
      const notice = classSharingNotice(episode)
      if (notice.disclosureHash !== request.disclosureHash)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
      const where = { ...currentSharingWhere(episode), respondentUserId: actor.userId, respondentType }
      const prior = await tx.assessmentAttemptConsent.findFirst({ where, select: { id: true } })
      if (request.allowed === Boolean(prior)) return { allowed: request.allowed }
      if (request.allowed) {
        const receipt = createAttemptConsent({ consentVersion, subjectUserId: episode.subjectStudentId,
          respondentUserId: actor.userId, respondentType, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
        })
        await tx.assessmentAttemptConsent.create({ data: {
          id: receipt.consentId, consentVersion, subjectUserId: receipt.subjectUserId, respondentUserId: receipt.respondentUserId,
          respondentType, purpose: receipt.purpose, visibilityScope: receipt.visibilityScope, consentHash: receipt.consentHash,
          acceptedAt: new Date(receipt.acceptedAt!), shareTargetsJson: ['CLASS_TEACHER_AGGREGATE'],
        } })
      } else {
        await tx.assessmentAttemptConsent.updateMany({ where, data: { revokedAt: new Date() } })
      }
      await appendAudit(tx, { organizationId: episode.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_CLASS_SHARING_CHANGED', targetType: 'MATH_SUPPORT_EPISODE', targetId: id,
        payload: { allowed: request.allowed, disclosureHash: notice.disclosureHash },
      })
      return { allowed: request.allowed }
    },
  })
}

export async function hasMathSupportClassSharing(tx: Tx, episode: MathSupportEpisode) {
  const records = await tx.assessmentAttemptConsent.findMany({ where: currentSharingWhere(episode),
    select: { respondentType: true, respondentUserId: true, shareTargetsJson: true },
  })
  const allowed = records.filter(row => Array.isArray(row.shareTargetsJson) && row.shareTargetsJson.includes('CLASS_TEACHER_AGGREGATE'))
  const student = allowed.some(row => row.respondentType === 'SELF' && row.respondentUserId === episode.subjectStudentId)
  const guardians = allowed.flatMap(row => row.respondentType === 'PARENT' && row.respondentUserId ? [row.respondentUserId] : [])
  if (!student || !guardians.length) return false
  try {
    await verifyGuardianConsent(tx, episode, false, guardians)
    return true
  } catch (error) {
    if (error instanceof MathSupportEpisodeError && error.code === 'MATH_SUPPORT_GUARDIAN_CONSENT_REQUIRED') return false
    throw error
  }
}
