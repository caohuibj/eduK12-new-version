import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { MathSupportEpisodeError } from './episode.service'
import { readMathSupportRetestOrigin, unavailableRetest } from './retest-origin'
import { readOwnMathSupportEpisodeReport } from './student-report.service'

export async function readOwnMathSupportRetest(actor: AuthenticatedPrincipal, episodeId: string) {
  if (actor.accountDomain !== 'SCHOOL' || actor.role !== 'STUDENT') throw unavailableRetest()
  const episode = await prisma.mathSupportEpisode.findFirst({ where: { id: episodeId, subjectStudentId: actor.userId } })
  const previousAttemptId = episode?.previousAttemptId
  if (!episode?.retestUse || !previousAttemptId) throw unavailableRetest()

  const current = await readOwnMathSupportEpisodeReport({ actor, episodeId, audience: 'STUDENT' })
  if (current.status !== 'READY') return { status: 'PENDING' as const }
  const practice = episode.retestUse === 'PRACTICE'
  const context = { practice, message: practice
    ? '这次是教学复看。两份记录供分别阅读。'
    : '两次使用不同卷。A/B 卷尚无等值证据，两份记录供分别阅读。' }
  const project = (form: string, report: typeof current) => ({
    form, completedAt: report.generatedAt,
    cards: report.report.cards.filter(card => card.type === 'task' || card.type === 'self').map(card => card.text),
  })
  try {
    const previousSource = await readMathSupportRetestOrigin(prisma, { ...episode, previousAttemptId })
    const prior = await readOwnMathSupportEpisodeReport({ actor, episodeId: previousSource.episode.id, audience: 'STUDENT', revision: 1 })
    if (prior.status !== 'READY') throw unavailableRetest()
    return { status: 'READY' as const, ...context, previous: project(previousSource.form, prior), current: project(episode.form, current) }
  } catch (error) {
    if (!(error instanceof MathSupportEpisodeError) || ![404, 409].includes(error.statusCode)) throw error
    return { status: 'READY' as const, ...context, previous: null, current: project(episode.form, current) }
  }
}
