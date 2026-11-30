import { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { appendAudit, executeCommand } from '../organization/service'
import { assertEditor, MathSupportEpisodeError } from './episode.service'

const cancellable = ['DRAFT', 'ASSIGNED', 'IN_PROGRESS', 'REPORT_READY', 'FOLLOW_UP']
const closable = ['REPORT_READY', 'FOLLOW_UP']
export const cancelMathSupportSchema = z.object({
  reasonCode: z.enum(['REQUESTED', 'WRONG_ASSIGNMENT', 'SCHEDULE_CHANGED', 'OTHER']),
}).strict()

export const mathSupportLifecycleCapabilities = (status: string) => ({
  canCancel: cancellable.includes(status), canClose: closable.includes(status),
})

export async function finishMathSupportEpisode(input: {
  actor: AuthenticatedPrincipal; episodeId: string; revision: number; commandKey: string;
  transition: { status: 'CANCELLED'; reasonCode: z.output<typeof cancelMathSupportSchema>['reasonCode'] } | { status: 'CLOSED' }
}) {
  const { actor, episodeId, revision, commandKey, transition } = input
  const denied = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_EPISODE_UNAVAILABLE')
  const initial = await prisma.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!initial) throw denied()
  const access = await assertEditor(prisma, actor, initial)
  if (access.orgRole !== 'ORG_ADMIN' && initial.responsibleActorId !== actor.userId) throw denied()
  return executeCommand({
    organizationId: initial.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_EPISODE_FINISH', episodeId, revision, transition },
    work: async (tx, domainEventId) => {
      await tx.$queryRaw`SELECT id FROM math_support_episodes WHERE id = ${episodeId} FOR UPDATE`
      const episode = await tx.mathSupportEpisode.findUnique({ where: { id: episodeId } })
      if (!episode) throw denied()
      const current = await assertEditor(tx, actor, episode)
      if (current.orgRole !== 'ORG_ADMIN' && episode.responsibleActorId !== actor.userId) throw denied()
      if (episode.revision !== revision) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
      const permitted = mathSupportLifecycleCapabilities(episode.status)
      if (transition.status === 'CANCELLED' ? !permitted.canCancel : !permitted.canClose)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_EPISODE_TRANSITION_UNAVAILABLE')
      const revoked = await tx.mathSupportRoleLink.updateMany({
        where: { episodeId, status: { in: ['INVITED', 'STARTED'] } }, data: { status: 'REVOKED' },
      })
      const updated = await tx.mathSupportEpisode.update({ where: { id: episodeId },
        data: { status: transition.status, revision: { increment: 1 } }, select: { id: true, status: true, revision: true } })
      await appendAudit(tx, { organizationId: episode.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_EPISODE_' + transition.status, targetType: 'MATH_SUPPORT_EPISODE', targetId: episodeId,
        payload: { previousStatus: episode.status, ...transition, revokedRoleCount: revoked.count } })
      return updated
    },
  })
}
