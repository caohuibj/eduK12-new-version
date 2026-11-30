import { canonicalHash } from '../assessment-runtime/canonical'
import type { CompositeFinalFactsV1 } from '../assessment-runtime/composite-final.contract'
import type { CompositePublicationPlanV1 } from '../assessment-runtime/composite-publication-plan'
import { readMathSupportOpportunity } from './adult-opportunity'
import { MathSupportEpisodeError } from './episode.service'
import type { mathSupportSituationalFacts } from './native-situation'
import type { MathSupportMaterialBinding } from './material-bindings'
import { readMathSupportDimensions, type MathSupportCard, type MathSupportSource } from './report-payload'
import reportRules from './materials/report_rules.json'

export function buildPrivateAdultReport(input: {
  targetId: string
  assignmentId: string
  ownSelfRun?: boolean
  role: 'PARENT' | 'TEACHER_OBSERVER' | 'TEACHER_CLASS'
  bindings: readonly MathSupportMaterialBinding[]
  plan: CompositePublicationPlanV1
  facts: CompositeFinalFactsV1
  factsHash: string
}) {
  const { targetId, assignmentId, ownSelfRun, role, bindings, plan, facts, factsHash } = input
  const gate = plan.mathSupportOpportunity
  const context = gate && facts.units[gate.contextSlotKey]
  if (!gate || context?.unitType !== 'FORM_SECTION' || facts.publicationHash !== plan.publicationHash
    || facts.compositeId !== plan.compositeId || facts.slotSetHash !== plan.slotSetHash)
    throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
  const opportunity = readMathSupportOpportunity(gate, context.typedValues)
  const sourceRefs: MathSupportSource[] = []
  const cards: MathSupportCard[] = []
  const addRef = (binding: MathSupportMaterialBinding, definitionHash: string, sourceResultHash: string) => sourceRefs.push({
    finalId: [facts.attemptId, facts.attemptEpoch].join(':'),
    toolIdentity: { ...binding, definitionHash, sourceResultHash },
    sourceHash: factsHash,
  }) - 1
  const contextBinding = bindings.find(binding => binding.slotKey === gate.contextSlotKey)
  if (!contextBinding) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
  const contextRef = addRef(contextBinding, context.sourceDefinitionHash, context.sourceResultHash)

  const explanation = opportunity === 'SKIPPED_NO_OPPORTUNITY'
    ? '本次没有相应的观察或教学机会，已提交情境记录。'
    : opportunity === 'CONTEXT_LIMITED' ? '本次观察或教学的情境有限，请结合具体经历阅读。'
    : opportunity === 'UNCONFIRMED' ? '本次观察机会尚不明确，请结合具体经历阅读。' : null
  if (explanation) cards.push({ type: 'scope', text: explanation, sourceRefIndices: [contextRef] })

  let takeover: number | null = null
  const proposedActions: string[] = []
  for (const binding of bindings) {
    const slot = plan.slots.find(item => item.slotKey === binding.slotKey)
    const fact = facts.units[binding.slotKey]
    if (slot?.unitType === 'SITUATIONAL' && slot.mathSupportSituation && fact?.unitType === 'SITUATIONAL') {
      const source = fact.scores.mathSupportSituation as ReturnType<typeof mathSupportSituationalFacts> | undefined
      if (!source || source.identityHash !== slot.mathSupportSituation.identityHash) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
      const ref = addRef(binding, slot.definitionHash, fact.sourceResultHash)
      const ratings = ['很不可能', '较不可能', '较可能', '很可能']
      for (const scene of source.scenes) {
        const definition = slot.definition.scenes.find(item => item.sceneKey === scene.scenarioId)
        if (!definition) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_FINAL_INTEGRITY')
        if (scene.mode === 'single_choice') {
          const text = scene.correct === null ? '本次没有对这道数学案例作出判断。'
            : (scene.correct ? '本次选择符合这道案例的判断依据。' : '可以结合这道案例的依据再看一次。') + scene.feedback.rationale
          cards.push({ type: 'self', text, sourceRefIndices: [ref] })
          continue
        }
        const recorded = scene.ratings.filter(row => row.value !== null)
        const summary = recorded.map(row => {
          const channel = definition.channels.find(item => item.channelKey === row.optionId)
          return (channel?.prompt ?? '本项做法') + '（' + ratings[row.value!] + '）'
        })
        const eligible = [...recorded].filter(row => row.value! >= 2).sort((a, b) => b.value! - a.value!)
        for (const { actionId } of eligible) proposedActions.push(actionId)
        cards.push({ type: 'self',
          text: summary.length ? '本次情境选择。' + summary.join('。') + '。' + (eligible[0]?.feedback ?? '')
            : '本次情境暂未记录可回看的评级。',
          sourceRefIndices: [ref],
        })
      }
      continue
    }
    if (slot?.unitType !== 'SCALE' || fact?.unitType !== 'SCALE' || slot.mathSupportScale?.sourceType !== 'adult') continue
    const ref = addRef(binding, slot.definitionHash, fact.sourceResultHash)
    const isObserver = role === 'TEACHER_OBSERVER' || slot.instrumentKey.startsWith('math_parent_observer_')
    const section = isObserver ? '本次观察' : role === 'TEACHER_CLASS' ? '我的课堂支持做法' : '我的家庭支持做法'
    for (const { dimension, metric } of readMathSupportDimensions(slot.mathSupportScale.dimensions, fact)) {
      const { value, validN, plannedN } = metric
      const branch = value === null ? 3 : value < 1 ? 0 : value < 2 ? 1 : 2
      const valueText = value === null ? '' : '均值 ' + value.toFixed(2) + '/3。'
      cards.push({ type: isObserver ? 'observer' : 'self', metric, sourceRefIndices: [ref, contextRef],
        ...(isObserver ? { observationDimension: dimension.id } : {}),
        text: section + ' · ' + dimension.label + '。有效作答 ' + validN + '/' + plannedN + ' 题。' + valueText + dimension.feedback[branch] })
      if (role === 'PARENT' && !isObserver && dimension.id === 'takeover_pressure' && value !== null && value >= 2) takeover = ref
    }
  }

  const rule = takeover !== null ? reportRules.rules.find(entry => entry.id === 'RF06') : null
  if (rule && takeover !== null) cards.push({ type: 'action', text: rule.shortText, sourceRefIndices: [takeover] })
  const primaryActionIds = [...new Set([...(rule?.actionIds ?? []), ...proposedActions])].slice(0, reportRules.maximumPrimaryActions)
  if (!primaryActionIds.length) primaryActionIds.push(reportRules.defaultActionWhenNoUsableEvidence)
  const body = {
    ...(ownSelfRun ? { selfRunId: targetId } : role === 'TEACHER_CLASS' ? { classContextId: targetId } : { episodeId: targetId }), assignmentId, factsHash, generatedAt: facts.completedAt, ruleVersion: reportRules.version,
    report: {
      reportKey: reportRules.reportIdentity.key, reportVersion: reportRules.reportIdentity.version, revision: 1,
      audience: ownSelfRun ? 'TEACHER_SELF' : role === 'PARENT' ? 'PARENT' : role === 'TEACHER_CLASS' ? 'TEACHER_CLASS' : 'TEACHER_CASE',
      title: role === 'PARENT' ? '我的家庭数学学习支持记录' : role === 'TEACHER_CLASS' ? '我的课堂数学支持记录' : '我的学生数学学习观察记录',
      primaryActionIds,
      cards, sourceRefs,
    },
  }
  return { ...body, bodyHash: canonicalHash(body) }
}
