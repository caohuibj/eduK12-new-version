import type { Prisma } from '@prisma/client'
import { formSchema } from './catalog'
import { MathSupportEpisodeError } from './episode.service'
import { verifyMathSupportRoleConsent } from './role-assignment.service'
import { readMathSupportFrozenEpisode } from './role-publication'

export const minimumMathSupportRetestDays = 14
export type MathSupportRetestUse = 'MEASUREMENT' | 'PRACTICE'
export const unavailableRetest = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_RETEST_UNAVAILABLE')

export async function readMathSupportRetestOrigin(db: Prisma.TransactionClient, input: {
  previousAttemptId: string; schoolId: string; classId: string; subjectStudentId: string; band: string
}, now = new Date()) {
  const prior = await db.mathSupportRoleLink.findUnique({
    where: { attemptId: input.previousAttemptId }, include: { episode: true },
  })
  const episode = prior?.episode
  if (!prior?.sourceFinalEpoch || !prior.sourceHash || !episode || prior.role !== 'STUDENT' || prior.status !== 'FINAL'
    || prior.respondentId !== input.subjectStudentId || episode.subjectStudentId !== input.subjectStudentId
    || episode.schoolId !== input.schoolId || episode.classId !== input.classId || episode.band !== input.band
    || episode.retestUse === 'PRACTICE' || !['REPORT_READY', 'FOLLOW_UP', 'CLOSED'].includes(episode.status)) throw unavailableRetest()
  const [attempt, final] = await Promise.all([
    db.compositeAssessmentAttempt.findUnique({ where: { id: input.previousAttemptId }, select: {
      userId: true, subjectUserId: true, consentId: true, status: true, attemptEpoch: true, publicationHash: true, compositeAssessmentId: true,
    } }),
    db.compositeAttemptFinal.findUnique({ where: { attemptId_attemptEpoch: {
      attemptId: input.previousAttemptId, attemptEpoch: prior.sourceFinalEpoch,
    } }, select: { organizationId: true, factsHash: true, completedAt: true } }),
  ])
  if (!attempt?.consentId || attempt.userId !== input.subjectStudentId || attempt.subjectUserId !== input.subjectStudentId
    || attempt.status !== 'COMPLETED' || attempt.attemptEpoch !== prior.sourceFinalEpoch || attempt.publicationHash !== prior.publicationHash
    || attempt.compositeAssessmentId !== prior.compositeId || final?.organizationId !== input.schoolId || final.factsHash !== prior.sourceHash
    || final.completedAt > now) throw unavailableRetest()
  const { retentionPolicy } = readMathSupportFrozenEpisode(episode)
  if (now.getTime() - final.completedAt.getTime() >= retentionPolicy.retentionDays * 86_400_000) throw unavailableRetest()
  try {
    await verifyMathSupportRoleConsent(db, episode, prior, attempt.consentId)
  } catch (error) {
    if (error instanceof MathSupportEpisodeError && [404, 409].includes(error.statusCode)) throw unavailableRetest()
    throw error
  }
  return { episode, form: formSchema.parse(episode.form), completedAt: final.completedAt, link: prior, consentId: attempt.consentId }
}
