import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { loadMathSupportClassContext, verifyMathSupportClassroomConsent } from './class-context.service'
import { MathSupportEpisodeError } from './episode.service'
import { readMathSupportPrivateReport } from './report-payload'

export async function readOwnMathSupportClassReport(actor: AuthenticatedPrincipal, id: string, revision?: number) {
  const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_REPORT_UNAVAILABLE')
  const { context, snapshot } = await loadMathSupportClassContext(prisma, { id, actor })
  if (context.status !== 'FINAL') {
    if (revision) throw unavailable()
    return { status: 'PENDING' as const }
  }
  if ((revision !== undefined && revision !== 1) || !context.attemptId || !context.sourceFinalEpoch || !context.sourceHash) throw unavailable()

  const [attempt, final] = await Promise.all([
    prisma.compositeAssessmentAttempt.findUnique({ where: { id: context.attemptId }, select: {
      status: true, consentId: true, attemptEpoch: true, publicationHash: true, compositeAssessmentId: true,
      userId: true, subjectUserId: true, respondentUserId: true,
    } }),
    prisma.compositeAttemptFinal.findUnique({ where: { attemptId_attemptEpoch: {
      attemptId: context.attemptId, attemptEpoch: context.sourceFinalEpoch,
    } }, select: { organizationId: true, feedbackCipher: true, factsHash: true, completedAt: true } }),
  ])
  if (!attempt?.consentId || attempt.status !== 'COMPLETED' || attempt.userId !== actor.userId
    || attempt.subjectUserId !== actor.userId || attempt.respondentUserId !== actor.userId
    || attempt.attemptEpoch !== context.sourceFinalEpoch || attempt.publicationHash !== context.publicationHash
    || attempt.compositeAssessmentId !== context.compositeId || final?.organizationId !== context.schoolId
    || final.completedAt.getTime() + snapshot.retentionPolicy.retentionDays * 86_400_000 <= Date.now()
    || final.factsHash !== context.sourceHash) throw unavailable()
  try {
    await verifyMathSupportClassroomConsent(prisma, context, snapshot, attempt.consentId)
  } catch (error) {
    if (error instanceof MathSupportEpisodeError) throw unavailable()
    throw error
  }
  return readMathSupportPrivateReport({ target: { classContextId: id }, assignmentId: id, audience: 'TEACHER_CLASS', final })
}
