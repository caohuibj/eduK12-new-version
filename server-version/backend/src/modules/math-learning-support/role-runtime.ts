import type { CompositeAssessmentAttempt, Prisma } from '@prisma/client'
import type { Request } from 'express'
import { prisma } from '../../config/database'
import { loadCompositePublicationPlan, type CompositePublicationPlanV1 } from '../assessment-runtime/composite-publication-plan'
import type { AuthorizedWholeV2Attempt } from '../composite/whole-v2.routes'
import type { AuthenticatedPrincipal } from '../../types'
import { loadMathSupportClassContext, verifyMathSupportClassroomConsent } from './class-context.service'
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
  const classroom = await prisma.mathSupportClassContext.findUnique({ where: { attemptId }, select: { id: true } })
  if (classroom) return authorizeClassroomAttempt(actor, attemptId)
  const { episode, link, snapshot } = await loadMathSupportRole(prisma, { attemptId, actor })
  const attempt = await prisma.compositeAssessmentAttempt.findUnique({ where: { id: attemptId } })
  assertMathSupportAttempt(attempt, link, actor.userId, episode.subjectStudentId)
  const consentId = attempt.consentId
  await verifyMathSupportRoleConsent(prisma, episode, link, consentId)
  const plan = await loadCompositePublicationPlan(link.publicationHash)
  if (plan.compositeId !== link.compositeId) throw denied()
  const { authority, assertOpen } = wholeAuthority(attempt, episode.schoolId, snapshot, plan)
  return {
    ...authority,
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
      const { refreshMathSupportCaseReportsAfterFinal } = await import('./case-report-revisions')
      await refreshMathSupportCaseReportsAfterFinal(tx as Prisma.TransactionClient, episode, link)
    },
  }
}

function assertMathSupportAttempt(
  attempt: CompositeAssessmentAttempt | null,
  expected: { compositeId: string; publicationHash: string; status: string },
  respondentId: string, subjectId: string,
): asserts attempt is CompositeAssessmentAttempt & { consentId: string } {
  if (!attempt?.consentId || attempt.userId !== respondentId || attempt.respondentUserId !== respondentId
    || attempt.subjectUserId !== subjectId || attempt.compositeAssessmentId !== expected.compositeId
    || attempt.publicationHash !== expected.publicationHash
    || !((expected.status === 'STARTED' && attempt.status === 'IN_PROGRESS')
      || (expected.status === 'FINAL' && attempt.status === 'COMPLETED'))) throw denied()
}

function wholeAuthority(attempt: CompositeAssessmentAttempt, schoolId: string,
  snapshot: { period: { endsOn: string }; retentionPolicy: { retentionDays: number } }, plan: CompositePublicationPlanV1) {
  const checkpointCutoff = Math.min(new Date(snapshot.period.endsOn + 'T16:00:00Z').getTime(),
    attempt.startedAt.getTime() + snapshot.retentionPolicy.retentionDays * 86_400_000)
  const assertOpen = () => {
    if (attempt.status === 'IN_PROGRESS' && checkpointCutoff <= Date.now()) {
      throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_PERIOD_CLOSED')
    }
  }
  assertOpen()
  const authority: AuthorizedWholeV2Attempt = {
    attempt: {
      id: attempt.id, userId: attempt.userId, subjectUserId: attempt.subjectUserId,
      compositeAssessmentId: attempt.compositeAssessmentId, organizationId: schoolId,
      attemptEpoch: attempt.attemptEpoch, status: attempt.status, receiptOnly: true,
      startedAt: attempt.startedAt, publicationHash: plan.publicationHash, unitSeedsEncrypted: attempt.unitSeedsEncrypted,
    },
    plan, audience: 'authenticated', schoolMathSupport: true, timingEnabled: false,
    persistencePolicy: { draftCheckpointEnabled: true, draftTtlHours: null, localCognitiveEnabled: false, localCognitiveTtlHours: null },
    checkpointExpiresAt: () => new Date(checkpointCutoff),
  }
  return { authority, assertOpen }
}

async function authorizeClassroomAttempt(actor: AuthenticatedPrincipal, attemptId: string): Promise<AuthorizedWholeV2Attempt> {
  const { context, snapshot } = await loadMathSupportClassContext(prisma, { attemptId, actor })
  const attempt = await prisma.compositeAssessmentAttempt.findUnique({ where: { id: attemptId } })
  assertMathSupportAttempt(attempt, context, actor.userId, actor.userId)
  const consentId = attempt.consentId
  await verifyMathSupportClassroomConsent(prisma, context, snapshot, consentId)
  const plan = await loadCompositePublicationPlan(context.publicationHash)
  if (plan.compositeId !== context.compositeId) throw denied()
  const { authority, assertOpen } = wholeAuthority(attempt, context.schoolId, snapshot, plan)
  return {
    ...authority,
    verifyAuthorityInTx: async writerTx => {
      assertOpen()
      const tx = writerTx as Prisma.TransactionClient
      const current = await loadMathSupportClassContext(tx, { attemptId, actor, lock: true })
      if (current.context.id !== context.id || current.context.publicationHash !== context.publicationHash) throw denied()
      await verifyMathSupportClassroomConsent(tx, current.context, current.snapshot, consentId, true)
    },
    buildPrivateDeliveryFeedback: (facts, factsHash) => buildPrivateAdultReport({
      targetId: context.id, assignmentId: context.id, role: 'TEACHER_CLASS', bindings: snapshot.bindings, plan, facts, factsHash,
    }),
    recordDeliveryFinalInTx: async (tx, reference) => {
      const touched = await tx.$executeRaw`
        UPDATE math_support_class_contexts
        SET status = 'FINAL', source_final_epoch = ${reference.attemptEpoch}, source_hash = ${reference.factsHash}
        WHERE id = ${context.id} AND attempt_id = ${reference.attemptId} AND status = 'STARTED'
          AND publication_hash = ${reference.publicationHash}
      `
      if (touched !== 1) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_SCOPE_CHANGED')
    },
  }
}
