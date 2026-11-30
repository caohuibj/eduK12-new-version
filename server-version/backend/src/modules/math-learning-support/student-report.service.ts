import type { AuthenticatedPrincipal } from '../../types'
import { prisma } from '../../config/database'
import type { MathSupportEpisode, Prisma } from '@prisma/client'
import type { AudienceDisclosurePolicyV1 } from '../scale/policy/types'
import { resolveAudienceDisclosure } from '../scale/policy/disclosure'
import { calculateScoreRanges } from '../scale/scale-scoring'
import type { CompositeFinalFactsV1 } from '../assessment-runtime/composite-final.contract'
import type { CompositePublicationPlanV1 } from '../assessment-runtime/composite-publication-plan'
import { canonicalHash } from '../assessment-runtime/canonical'
import type { readMathSupportFrozenEpisode } from './role-publication'
import { MathSupportEpisodeError } from './episode.service'
import { readMathSupportActionCard } from './action-materials'
import { loadMathSupportRole, verifyMathSupportRoleConsent } from './role-assignment.service'
import { readMathSupportDimensions, readMathSupportPrivateReport, type MathSupportCard, type MathSupportSource } from './report-payload'
import reportRules from './materials/report_rules.json'

function unavailable() {
  return new MathSupportEpisodeError(404, 'MATH_SUPPORT_REPORT_UNAVAILABLE')
}

function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
  return value
}

export async function readOwnMathSupportEpisodeReport(input: {
  actor: Pick<AuthenticatedPrincipal, 'userId' | 'accountDomain' | 'platformRole' | 'role'>; episodeId: string; audience: 'STUDENT' | 'PARENT' | 'TEACHER_CASE'; revision?: number
}, db: Prisma.TransactionClient = prisma) {
  const { episodeId, actor, revision, audience } = input
  const role = { STUDENT: 'STUDENT', PARENT: 'PARENT', TEACHER_CASE: 'TEACHER_OBSERVER' }[audience]
  const id = await db.mathSupportRoleLink.findFirst({
    where: { episodeId, respondentId: actor.userId, role }, select: { id: true },
  })
  if (!id) throw unavailable()
  const { episode, link, snapshot } = await loadMathSupportRole(db, { id: id.id, actor })
  if (link.status !== 'FINAL') {
    if (revision) throw unavailable()
    return { status: 'PENDING' as const }
  }
  if ((revision !== undefined && revision !== 1) || !link.attemptId || !link.sourceFinalEpoch || !link.sourceHash) throw unavailable()

  const [attempt, final] = await Promise.all([
    db.compositeAssessmentAttempt.findUnique({ where: { id: link.attemptId }, select: {
      status: true, consentId: true, attemptEpoch: true, publicationHash: true, compositeAssessmentId: true, userId: true, subjectUserId: true,
    } }),
    db.compositeAttemptFinal.findUnique({ where: { attemptId_attemptEpoch: {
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
    await verifyMathSupportRoleConsent(db, episode, link, attempt.consentId)
  } catch (error) {
    if (error instanceof MathSupportEpisodeError) throw unavailable()
    throw error
  }
  const result = readMathSupportPrivateReport({ target: { episodeId: episode.id }, assignmentId: link.id, audience, final })
  if (result.status === 'PENDING') return result
  const ownerRole = audience === 'TEACHER_CASE' ? 'TEACHER' : audience
  return { ...result, actionCards: result.report.primaryActionIds
    .map(key => readMathSupportActionCard(key, episode.band))
    .filter(card => card.ownerRoles.includes(ownerRole))
    .map(card => ({ ...card, suggestedReviewDays: Math.min(card.suggestedReviewDays, snapshot.retentionPolicy.retentionDays) })),
  }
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

  const sourceRefs: MathSupportSource[] = []
  const cards: MathSupportCard[] = []
  let requestedConfidence: number | null = null
  let reengagementObserved = false
  let challengeObserved = false
  let monitoringObserved = false
  let restudyObserved = false
  let hasUsableEvidence = false
  let highBurden: number | null = null
  let highTension: number | null = null
  for (const [position, binding] of snapshot.materialBindings.STUDENT.entries()) {
    const slot = plan.slots.find(unit => unit.slotKey === binding.slotKey)
    const fact = facts.units[binding.slotKey]
    if (!slot || !fact) continue
    const sourceRef = () => sourceRefs.push({
      finalId: [facts.attemptId, facts.attemptEpoch].join(':'),
      toolIdentity: { ...binding, definitionHash: slot.definitionHash, sourceResultHash: fact.sourceResultHash,
        ...(slot.unitType === 'SCALE' && slot.mathSupportReuse ? { sourceId: slot.mathSupportReuse.combinationId,
          materialHash: slot.mathSupportReuse.combinationHash, parameterVersion: slot.mathSupportReuse.parameterVersion } : {}),
        ...(slot.unitType === 'COGNITIVE' && slot.mathSupportReusedCognitive ? {
          sourceId: slot.mathSupportReusedCognitive.configId, materialHash: slot.mathSupportReusedCognitive.sourceHash,
        } : {}) },
      sourceHash: factsHash,
    }) - 1

    if (fact.unitType === 'FORM_SECTION' && position === 0) {
      const goal = fact.typedValues[binding.slotKey + ':learning_goal']
      if (Array.isArray(goal) && goal.includes('confidence')) requestedConfidence = sourceRef()
    }
    if (fact.unitType === 'SCALE' && slot.unitType === 'SCALE' && slot.mathSupportScale?.sourceType === 'student') {
      const index = sourceRef()
      for (const { dimension, metric } of readMathSupportDimensions(slot.mathSupportScale.dimensions, fact)) {
        const { value, validN, plannedN } = metric
        hasUsableEvidence ||= value !== null
        if (value !== null && value >= 2) {
          if (dimension.id === 'burden') highBurden = index
          if (dimension.id === 'tension') highTension = index
        }
        const range = value === null ? null : value < 1 ? '较少认同这些描述。' : value < 2 ? '回答在中间范围。' : '较多认同这些描述。'
        const text = dimension.label + '，有效作答 ' + validN + '/' + plannedN + ' 题。'
          + (value === null ? '本次回答还不足。' : '均值 ' + value.toFixed(2) + '/3。' + range)
        cards.push({ type: 'self', text, sourceRefIndices: [index], metric })
      }
      continue
    }
    if (fact.unitType === 'SCALE' && slot.unitType === 'SCALE' && slot.mathSupportReuse) {
      const ref = sourceRef()
      const definitions = slot.definition.scoring.scores
      if (fact.scaleId !== slot.scaleId || fact.scores.length !== definitions.length)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
      if (!slot.mathSupportReuse.respondent.numericScores) {
        cards.push({ type: 'scope', text: slot.title + '的作答已记录。', sourceRefIndices: [ref] })
        continue
      }
      const ranges = calculateScoreRanges(slot.definition)
      definitions.forEach((dimension, index) => {
        const [value, status, , used] = fact.scores[index]
        const range = ranges.get(dimension.key)
        if (!range || dimension.source.type !== 'items' || dimension.source.aggregation !== 'mean'
          || (value !== null && (value < range.min || value > range.max)))
          throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
        const plannedN = dimension.source.items.length
        const validN = used?.length ?? plannedN
        if (validN > plannedN || (status === 'not_calculable') !== (value === null))
          throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
        hasUsableEvidence ||= value !== null
        const unit = range.min + '–' + range.max
        const measured = value === null ? '本次没有可报告的均值。' : '原量尺 ' + unit + '，本次均值 ' + value.toFixed(dimension.displayPrecision) + '。'
        cards.push({ type: 'self', text: dimension.label + '。' + measured, sourceRefIndices: [ref],
          ...(slot.mathSupportReuse!.respondent.resultQualityDetails ? {
            metric: { value, unit, validN, plannedN,
              quality: value === null ? 'unavailable' : status === 'limited' ? 'limited' : 'complete' },
          } : {}),
        })
      })
      continue
    }
    if (fact.unitType !== 'COGNITIVE' || slot.unitType !== 'COGNITIVE') continue
    if (slot.mathSupportReusedCognitive) {
      const ref = sourceRef()
      const disclosure = fact.effectiveDisclosure
        ? resolveAudienceDisclosure(fact.effectiveDisclosure as AudienceDisclosurePolicyV1, 'respondent') : null
      const metrics = disclosure?.numericScores === false ? [] : ['headline', 'user'].flatMap(layer => {
        const entries = fact.reportSummary[layer]
        return Array.isArray(entries) ? entries.flatMap(item => (
          item && typeof item.key === 'string' && typeof item.label === 'string'
          && typeof item.value === 'number' && Number.isFinite(item.value) && item.value === fact.metrics[item.key]
          && typeof item.formatted === 'string' ? [item.label + ' ' + item.formatted] : []
        )) : []
      }).slice(0, 3)
      hasUsableEvidence ||= metrics.length > 0
      cards.push({ type: 'task', sourceRefIndices: [ref], text: slot.title + '。'
        + (metrics.length ? metrics.join('，') + '。本次结果使用冻结的原配置。' : '已记录本次任务。') })
      continue
    }
    if (fact.testType === 'ml_math_challenge') {
      const validN = count(fact.metrics.validChoices)
      const higher = count(fact.metrics.higherChoices)
      const calibrated = count(fact.metrics.calibrated)
      const calibrationValid = count(fact.metrics.calibrationValid)
      const value = validN >= 8 ? higher / validN : null
      if (validN > 12 || higher > validN || calibrated > 1 || calibrationValid > 12
        || (!calibrated && validN) || fact.metrics.challengeChoiceRate !== value)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
      challengeObserved = validN > 0
      hasUsableEvidence ||= challengeObserved
      const text = calibrated ? '你在本次有效选择的 ' + validN + ' 轮中，有 ' + higher + ' 轮选择了负荷较高的练习。'
        : calibrationValid < 12 ? '这次的校准记录还不足。' : '这一组校准练习未形成可用的难度对照。'
      cards.push({ type: 'task', text, sourceRefIndices: [sourceRef()],
        metric: { value, unit: 'ratio', validN, plannedN: 12, quality: value === null ? 'unavailable' : validN < 12 ? 'limited' : 'complete' },
      })
      continue
    }
    if (fact.testType === 'ml_math_monitor') {
      const { planned, validAnswers, correctAnswers, pairedN, exposureValid } = Object.fromEntries(
        ['planned', 'validAnswers', 'correctAnswers', 'pairedN', 'exposureValid'].map(key => [key, count(fact.metrics[key])]))
      const accuracy = validAnswers ? correctAnswers / validAnswers : null
      const { brier, biasPP, absoluteErrorPP, auc } = fact.metrics
      const calibrationReady = exposureValid === 1 && pairedN >= 6
      const inRange = (value: unknown, minimum: number, maximum: number): value is number =>
        typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum
      if (planned !== 8 || validAnswers > planned || correctAnswers > validAnswers || pairedN > validAnswers
        || exposureValid > 1 || fact.metrics.accuracy !== accuracy
        || (calibrationReady ? !inRange(brier, 0, 1) || !inRange(biasPP, -100, 100) || !inRange(absoluteErrorPP, 0, 100)
          || (auc !== null && !inRange(auc, 0, 1)) : [brier, biasPP, absoluteErrorPP, auc].some(value => value !== null)))
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
      monitoringObserved = pairedN > 0
      hasUsableEvidence ||= accuracy !== null
      const ref = sourceRef()
      cards.push({ type: 'task', sourceRefIndices: [ref],
        text: validAnswers ? '新规则应用题有效作答 ' + validAnswers + ' 道，答对 ' + correctAnswers + ' 道。'
          : '本次新规则应用题没有有效作答。',
        metric: { value: accuracy, unit: 'ratio', validN: validAnswers, plannedN: planned,
          quality: accuracy === null ? 'unavailable' : validAnswers < planned ? 'limited' : 'complete' },
      })
      const examples: string[] = []
      for (const index of [1, 2]) {
        const item = fact.metrics['example' + index + 'Item']
        const judgment = fact.metrics['example' + index + 'Judgment']
        const correct = fact.metrics['example' + index + 'Correct']
        if (item === null && judgment === null && correct === null) continue
        if (!inRange(item, 1, planned) || !Number.isSafeInteger(item) || !inRange(judgment, 0, 1) || (correct !== 0 && correct !== 1))
          throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
        examples.push('第 ' + item + ' 题，答题前估计 ' + Math.round(judgment * 100) + '%，实际' + (correct ? '答对' : '未答对') + '。')
      }
      const summary = typeof brier === 'number' && typeof biasPP === 'number' && typeof absoluteErrorPP === 'number'
        ? '这次有 ' + pairedN + ' 道题可以对照把握和实际结果。概率预测误差为 ' + brier.toFixed(3)
          + '，平均偏差为 ' + biasPP.toFixed(1) + ' 个百分点，平均绝对差为 ' + absoluteErrorPP.toFixed(1)
          + ' 个百分点。' + (typeof auc === 'number' ? '把握排序 AUC 为 ' + auc.toFixed(3) + '。' : '本次配对只有一种答题结果，无法计算把握排序 AUC。')
        : !exposureValid ? '本次学习卡未完整呈现。' : '有效把握和答案的配对不足六题。'
      cards.push({ type: 'task', text: summary + examples.join(''), sourceRefIndices: [ref] })
      continue
    }
    if (fact.testType === 'ml_math_restudy') {
      const conditions = [{ key: 'self', label: '自选轮' }, { key: 'assigned', label: '指定轮' }] as const
      const ref = sourceRef()
      const gains = conditions.map(({ key, label }) => {
        const metric = (field: string) => fact.metrics[key + field]
        const preValid = count(metric('PreValid'))
        const preCorrect = count(metric('PreCorrect'))
        const postValid = count(metric('PostValid'))
        const postCorrect = count(metric('PostCorrect'))
        const pairedN = count(metric('PairedN'))
        const gain = metric('PairedGainPp')
        if (preValid > 12 || preCorrect > preValid || postValid > 12 || postCorrect > postValid
          || pairedN > Math.min(preValid, postValid)
          || (gain !== null && (typeof gain !== 'number' || !Number.isFinite(gain) || Math.abs(gain) > 100 || pairedN < 9)))
          throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
        hasUsableEvidence ||= preValid + postValid > 0
        const pre = '前测有效 ' + preValid + ' 题，答对 ' + preCorrect + ' 题。'
          + (preValid >= 9 ? '正确率 ' + (100 * preCorrect / preValid).toFixed(1) + '%。' : '')
        const post = '后测有效 ' + postValid + ' 题，答对 ' + postCorrect + ' 题。'
          + (postValid >= 9 ? '正确率 ' + (100 * postCorrect / postValid).toFixed(1) + '%。' : '')
        const text = label + '。' + pre + post + '前后配对 ' + pairedN + ' 题。'
          + (gain !== null ? '配对变化 ' + gain.toFixed(1) + ' 个百分点。' : '本轮未达到报告配对变化的条件。')
        cards.push({ type: 'task', text, sourceRefIndices: [ref] })
        if (key === 'self' && count(metric('SelectedN')) === 4) {
          const selectedWeak = count(metric('SelectedWeakN'))
          const selectedMissing = count(metric('SelectedMissingN'))
          const weak = count(metric('WeakN'))
          const coverage = weak ? selectedWeak / Math.min(4, weak) : null
          if (weak !== preValid - preCorrect || selectedWeak > weak || selectedWeak + selectedMissing > 4
            || metric('WeakSelectionCoverage') !== coverage)
            throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
          restudyObserved = true
          const description = '你选择的 4 张重学卡中，有 ' + selectedWeak + ' 张对应前测中观察到的错误，另有 '
            + selectedMissing + ' 张前测没有有效答案。'
            + (weak ? '这是本次选择对已观察错误的覆盖。' : '前测没有观察到错误，暂不能给出覆盖比例。')
          cards.push({ type: 'task', text: description, sourceRefIndices: [ref],
            metric: { value: coverage, unit: 'ratio', validN: Math.min(4, weak), plannedN: 4,
              quality: coverage === null ? 'unavailable' : 'complete' } })
        }
        return gain
      })
      const crossDay = count(fact.metrics.crossDay)
      const [self, assigned] = gains
      const difference = !crossDay && self !== null && assigned !== null ? self - assigned : null
      if (crossDay > 1 || fact.metrics.gainDifferencePp !== difference) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
      cards.push({ type: 'task', sourceRefIndices: [ref],
        text: (crossDay ? '两轮跨日完成，按各轮结果回看。'
          : difference === null ? '' : '本次自选轮与指定轮的配对变化相差 ' + difference.toFixed(1) + ' 个百分点。')
          + '前后练习用了不同输入。前测回看本身也可能帮助记忆，结果反映本次练习。' })
      if (restudyObserved) cards.push({ type: 'action', sourceRefIndices: [ref],
        text: '在已批改的作业上圈出两道想再学的题，写下原因。先试着解释，再做一次。隔一天找一道同结构的新题核对。' })
      continue
    }
    if (fact.testType === 'ml_math_reengage') {
      const { planned, errorOpportunities, reengaged, hintChosen, validRetryResponses, retryCorrect } =
        Object.fromEntries(['planned', 'errorOpportunities', 'reengaged', 'hintChosen', 'validRetryResponses', 'retryCorrect']
          .map(key => [key, count(fact.metrics[key])]))
      const rate = errorOpportunities >= 3 ? reengaged / errorOpportunities : null
      const accuracy = validRetryResponses >= 3 ? retryCorrect / validRetryResponses : null
      if (planned !== 6 || errorOpportunities > planned || reengaged > errorOpportunities
        || hintChosen > reengaged || validRetryResponses > reengaged || retryCorrect > validRetryResponses
        || fact.metrics.reengageRate !== rate || fact.metrics.retryAccuracy !== accuracy)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
      reengagementObserved = errorOpportunities > 0
      hasUsableEvidence ||= reengagementObserved
      const ref = sourceRef()
      cards.push({ type: 'task', sourceRefIndices: [ref],
        text: errorOpportunities ? '本次出现 ' + errorOpportunities + ' 次真实错误机会，你有 ' + reengaged
          + ' 次选择继续，其中 ' + hintChosen + ' 次先看一步提示。' : '这次活动没有出现可观察的错误机会。',
        metric: { value: rate, unit: 'ratio', validN: errorOpportunities, plannedN: planned,
          quality: rate === null ? 'unavailable' : 'complete' },
      })
      if (validRetryResponses > 0) cards.push({ type: 'task', sourceRefIndices: [ref],
        text: '本次有效重试 ' + validRetryResponses + ' 次，答对 ' + retryCorrect + ' 次。',
        metric: { value: accuracy, unit: 'ratio', validN: validRetryResponses, plannedN: reengaged,
          quality: accuracy === null ? 'unavailable' : 'complete' },
      })
      continue
    }
    const counts = { valid: count(fact.metrics.valid), correct: count(fact.metrics.correct),
      planned: count(fact.metrics.planned), notTaught: count(fact.metrics.notTaught) }
    const { valid, correct, planned, notTaught } = counts
    if (valid > planned || correct > valid || notTaught > planned || planned !== 8)
      throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
    const value = valid >= 6 ? correct / valid : null
    if (fact.metrics.accuracy !== value) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
    hasUsableEvidence ||= value !== null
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

  const ruleEvidence: Record<string, number | null> = { RF03: requestedConfidence, RF04: highBurden, RF05: highTension }
  const actionRules = reportRules.rules.filter(rule => Object.prototype.hasOwnProperty.call(ruleEvidence, rule.id)
    && ruleEvidence[rule.id] !== null).sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))
  if (episode.retestUse === 'PRACTICE') cards.unshift({ type: 'scope', sourceRefIndices: [],
    text: '这次是教学复看。记录只描述这一次练习，前后变化不作解释。' })
  const primaryActionIds = [...new Set(actionRules.flatMap(rule => rule.actionIds))].slice(0, reportRules.maximumPrimaryActions)
  if (!primaryActionIds.length) primaryActionIds.push(reengagementObserved ? 'math_student_error_help'
    : monitoringObserved ? 'math_student_monitoring' : challengeObserved || restudyObserved ? 'math_student_autonomy' : hasUsableEvidence ? 'math_task_quantity' : reportRules.defaultActionWhenNoUsableEvidence)
  for (const rule of actionRules) {
    if (rule.actionIds.some(id => primaryActionIds.includes(id))) {
      cards.push({ type: 'action', text: rule.shortText, sourceRefIndices: [ruleEvidence[rule.id]!] })
    }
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
