import type { AuthenticatedPrincipal } from '../../types'
import { prisma } from '../../config/database'
import type { MathSupportEpisode } from '@prisma/client'
import type { CompositeFinalFactsV1 } from '../assessment-runtime/composite-final.contract'
import type { CompositePublicationPlanV1 } from '../assessment-runtime/composite-publication-plan'
import { decryptCompactField } from '../assessment-runtime/compact-field-codec'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { readMathSupportFrozenEpisode } from './role-publication'
import { MathSupportEpisodeError } from './episode.service'
import { loadMathSupportRole, verifyMathSupportRoleConsent } from './role-assignment.service'
import reportRules from './materials/report_rules.json'

function unavailable() {
  return new MathSupportEpisodeError(404, 'MATH_SUPPORT_REPORT_UNAVAILABLE')
}

type Metric = { value: number | null; unit: string; validN: number; plannedN: number; quality: 'complete' | 'limited' | 'unavailable' }
type Card = { type: 'task' | 'scope' | 'source_status' | 'action'; text: string; sourceRefIndices: number[]; metric?: Metric }

function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
  return value
}

export async function readMathSupportStudentReport(input: { actor: AuthenticatedPrincipal; episodeId: string; revision?: number }) {
  const { episodeId, actor, revision } = input
  const id = await prisma.mathSupportRoleLink.findFirst({
    where: { episodeId, respondentId: actor.userId, role: 'STUDENT' }, select: { id: true },
  })
  if (!id) throw unavailable()
  const { episode, link, snapshot } = await loadMathSupportRole(prisma, { id: id.id, actor })
  if (link.status !== 'FINAL') {
    if (revision) throw unavailable()
    return { status: 'PENDING' as const }
  }
  if ((revision !== undefined && revision !== 1) || !link.attemptId || !link.sourceFinalEpoch || !link.sourceHash) throw unavailable()

  const [attempt, final] = await Promise.all([
    prisma.compositeAssessmentAttempt.findUnique({ where: { id: link.attemptId }, select: {
      status: true, consentId: true, attemptEpoch: true, publicationHash: true, compositeAssessmentId: true, userId: true, subjectUserId: true,
    } }),
    prisma.compositeAttemptFinal.findUnique({ where: { attemptId_attemptEpoch: {
      attemptId: link.attemptId, attemptEpoch: link.sourceFinalEpoch,
    } }, select: { organizationId: true, feedbackCipher: true, factsHash: true, completedAt: true } }),
  ])
  if (!attempt?.consentId || attempt.status !== 'COMPLETED' || attempt.userId !== actor.userId
    || attempt.subjectUserId !== episode.subjectStudentId || attempt.attemptEpoch !== link.sourceFinalEpoch
    || attempt.publicationHash !== link.publicationHash || attempt.compositeAssessmentId !== link.compositeId
    || final?.organizationId !== episode.schoolId || final.completedAt.getTime() + snapshot.retentionPolicy.retentionDays * 86_400_000 <= Date.now()
    || final.factsHash !== link.sourceHash) {
    throw unavailable()
  }
  try {
    await verifyMathSupportRoleConsent(prisma, episode, link, attempt.consentId)
  } catch (error) {
    if (error instanceof MathSupportEpisodeError) throw unavailable()
    throw error
  }
  if (!final.feedbackCipher) return { status: 'PENDING' as const }
  const stored = decryptCompactField<ReturnType<typeof buildPrivateStudentReport>>(final.feedbackCipher)
  const { bodyHash, ...body } = stored
  if (stored.episodeId !== episode.id || stored.assignmentId !== link.id || stored.factsHash !== final.factsHash
    || stored.report.audience !== 'STUDENT' || stored.report.revision !== 1 || stored.generatedAt !== final.completedAt.toISOString()
    || canonicalHash(body) !== bodyHash) throw unavailable()
  return { status: 'READY' as const, report: stored.report, generatedAt: stored.generatedAt }
}

export function buildPrivateStudentReport(input: {
  episode: MathSupportEpisode
  assignmentId: string
  snapshot: ReturnType<typeof readMathSupportFrozenEpisode>
  plan: CompositePublicationPlanV1
  facts: CompositeFinalFactsV1
  factsHash: string
}) {
  const { episode, assignmentId, snapshot, plan, facts, factsHash } = input
  if (facts.compositeId !== plan.compositeId || facts.publicationHash !== plan.publicationHash || facts.slotSetHash !== plan.slotSetHash) {
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
  }

  const sourceRefs: Array<{ finalId: string; toolIdentity: object; sourceHash: string }> = []
  const cards: Card[] = []
  let requestedConfidence: number | null = null
  let hasUsableTask = false
  for (const [position, binding] of snapshot.materialBindings.STUDENT.entries()) {
    const slot = plan.slots.find(unit => unit.slotKey === binding.slotKey)
    const fact = facts.units[binding.slotKey]
    if (!slot || !fact) continue
    const sourceRef = () => sourceRefs.push({
      finalId: [facts.attemptId, facts.attemptEpoch].join(':'),
      toolIdentity: { ...binding, definitionHash: slot.definitionHash, sourceResultHash: fact.sourceResultHash },
      sourceHash: factsHash,
    }) - 1

    if (fact.unitType === 'FORM_SECTION' && position === 0) {
      const goal = fact.typedValues[binding.slotKey + ':learning_goal']
      if (Array.isArray(goal) && goal.includes('confidence')) requestedConfidence = sourceRef()
    }
    if (fact.unitType !== 'COGNITIVE' || slot.unitType !== 'COGNITIVE') continue
    const counts = { valid: count(fact.metrics.valid), correct: count(fact.metrics.correct),
      planned: count(fact.metrics.planned), notTaught: count(fact.metrics.notTaught) }
    const { valid, correct, planned, notTaught } = counts
    if (valid > planned || correct > valid || notTaught > planned || planned !== 8)
      throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
    const value = valid >= 6 ? correct / valid : null
    if (fact.metrics.accuracy !== value) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
    hasUsableTask ||= value !== null
    cards.push({ type: 'task',
      text: slot.title + '，有效作答 ' + valid + '/' + planned + ' 道，答对 ' + correct + ' 道。'
        + (notTaught ? notTaught + ' 道尚未学习。' : '') + (value === null ? '这部分观察还不足。' : ''),
      sourceRefIndices: [sourceRef()],
      metric: { value, unit: 'ratio', validN: valid, plannedN: planned,
        quality: value === null ? 'unavailable' : valid < planned ? 'limited' : 'complete' },
    })
  }
  if (snapshot.definition.coverageIncomplete || snapshot.materialBindings.STUDENT.some(binding =>
    !plan.slots.some(slot => slot.slotKey === binding.slotKey))) {
    cards.push({ type: 'scope', text: '有些计划内容本次未施测，请结合实际完成的部分阅读。', sourceRefIndices: [] })
  }
  if (episode.band === 'K') {
    cards.push({ type: 'scope', text: '这些游戏记录你这一次做了什么。每次的材料和情况可能不同。', sourceRefIndices: [] })
  }
  cards.push({ type: 'source_status', text: '这是本次学生作答的记录，可以先选一个愿意尝试的小步骤。', sourceRefIndices: [] })

  const action = reportRules.rules.find(rule => rule.predicate === 'LEARNER_GOAL_SELECTED')
  const primaryActionIds = requestedConfidence !== null && action ? action.actionIds
    : hasUsableTask ? ['math_task_quantity'] : [reportRules.defaultActionWhenNoUsableEvidence]
  if (requestedConfidence !== null && action) {
    cards.push({ type: 'action', text: action.shortText, sourceRefIndices: [requestedConfidence] })
  }
  const body = {
    episodeId: episode.id, assignmentId, factsHash, generatedAt: facts.completedAt, ruleVersion: reportRules.version,
    report: {
      reportKey: snapshot.reportIdentity.key, reportVersion: snapshot.reportIdentity.version, revision: 1,
      audience: 'STUDENT' as const, title: '我的数学学习记录', primaryActionIds, cards, sourceRefs,
    },
  }
  return { ...body, bodyHash: canonicalHash(body) }
}
