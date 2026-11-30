import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { prisma } from '../../config/database'
import { loadCompositePublicationPlan } from '../assessment-runtime/composite-publication-plan'
import type { AuthorizedWholeV2Attempt } from '../composite/whole-v2.routes'
import { buildPrivateAdultReport } from './adult-report'
import { buildPrivateStudentReport } from './student-report.service'
import { MathSupportEpisodeError } from './episode.service'
import { loadMathSupportRole, verifyMathSupportRoleConsent } from './role-assignment.service'

function denied() {
  return new MathSupportEpisodeError(404, 'MATH_SUPPORT_TASK_UNAVAILABLE')
}

export async function authorizeMathSupportWholeV2(req: Request): Promise<AuthorizedWholeV2Attempt> {
  if (!req.user || req.user.accountDomain !== 'SCHOOL') throw denied()
  const { attemptId } = req.params
  const actor = req.user
  const { episode, link, snapshot } = await loadMathSupportRole(prisma, { attemptId, actor })
  const attempt = await prisma.compositeAssessmentAttempt.findUnique({ where: { id: attemptId } })
  if (!attempt || !attempt.consentId || attempt.userId !== actor.userId || attempt.subjectUserId !== episode.subjectStudentId
    || attempt.compositeAssessmentId !== link.compositeId || attempt.publicationHash !== link.publicationHash
    || !((link.status === 'STARTED' && attempt.status === 'IN_PROGRESS') || (link.status === 'FINAL' && attempt.status === 'COMPLETED'))) {
    throw denied()
  }
  const consentId = attempt.consentId
  const checkpointCutoff = Math.min(new Date(snapshot.period.endsOn + 'T16:00:00Z').getTime(),
    attempt.startedAt.getTime() + snapshot.retentionPolicy.retentionDays * 86_400_000)
  const assertOpen = () => {
    if (attempt.status === 'IN_PROGRESS' && checkpointCutoff <= Date.now()) {
      throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_PERIOD_CLOSED')
    }
  }
  assertOpen()
  await verifyMathSupportRoleConsent(prisma, episode, link, consentId)
  const plan = await loadCompositePublicationPlan(link.publicationHash)
  if (plan.compositeId !== link.compositeId) throw denied()
  // Operate on native WHOLE records and scope the role's own read to the
  // current relationship and the disclosure actually accepted at START.
  return {
    attempt: {
      id: attempt.id, userId: attempt.userId, subjectUserId: attempt.subjectUserId,
      compositeAssessmentId: attempt.compositeAssessmentId, organizationId: episode.schoolId,
      attemptEpoch: attempt.attemptEpoch, status: attempt.status, receiptOnly: true,
      startedAt: attempt.startedAt, publicationHash: link.publicationHash, unitSeedsEncrypted: attempt.unitSeedsEncrypted,
    },
    plan, audience: 'authenticated', schoolMathSupport: true,
    timingEnabled: false,
    persistencePolicy: { draftCheckpointEnabled: true, draftTtlHours: null, localCognitiveEnabled: false, localCognitiveTtlHours: null },
    checkpointExpiresAt: () => new Date(checkpointCutoff),
    verifyAuthorityInTx: async writerTx => {
      assertOpen()
      const tx = writerTx as Prisma.TransactionClient
      const current = await loadMathSupportRole(tx, { attemptId, actor, lock: true })
      if (current.link.id !== link.id || current.link.publicationHash !== link.publicationHash) throw denied()
      await verifyMathSupportRoleConsent(tx, current.episode, current.link, consentId, true)
    },
    buildPrivateDeliveryFeedback: (facts, factsHash) => {
      if (link.role === 'STUDENT') return buildPrivateStudentReport({ episode, assignmentId: link.id, snapshot, plan, facts, factsHash })
      if (link.role !== 'PARENT' && link.role !== 'TEACHER_OBSERVER') throw denied()
      return buildPrivateAdultReport({ targetId: episode.id, assignmentId: link.id, role: link.role,
        bindings: snapshot.materialBindings[link.role], plan, facts, factsHash })
    },
    recordDeliveryFinalInTx: async (tx, reference) => {
      const touched = await tx.$executeRaw`
        UPDATE math_support_role_links
        SET status = 'FINAL', source_final_epoch = ${reference.attemptEpoch}, source_hash = ${reference.factsHash}
        WHERE id = ${link.id} AND attempt_id = ${reference.attemptId} AND status = 'STARTED'
          AND publication_hash = ${reference.publicationHash}
      `
      if (touched !== 1) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_SCOPE_CHANGED')
      if (link.role === 'STUDENT') {
        await tx.$executeRaw`
          UPDATE math_support_episodes
          SET status = 'REPORT_READY', revision = revision + 1, updated_at = ${reference.completedAt}
          WHERE id = ${episode.id} AND status IN ('ASSIGNED', 'IN_PROGRESS')
        `
      }
    },
  }
}
