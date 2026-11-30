import type { CompositePublicationPlanV1 } from '../../assessment-runtime/composite-publication-plan'
import { readCompositeFinalFacts, type CompositeFinalDb, type LoadedCompositeFinalFacts } from '../../assessment-runtime/composite-final.reader'
import { parseFrozenCognitiveAbilityBinding } from '../contract/freeze'
import type { CognitiveAbilityTaskId } from '../contract/manifest'
import { cognitiveAbilityTaskLabels } from './projection'

type NativeReportAuthorization = {
  attemptId: string
  attemptEpoch: number
  organizationId: string | null
  audience: 'participant' | 'parent' | 'professional'
  permittedSlotKeys: ReadonlySet<string>
  permittedMetricsBySlot?: ReadonlyMap<string, ReadonlySet<string>>
}

type ReviewedTaskScore = {
  taskId: string
  bindingHash: string
  status: string
  pendingItems: number
  validItems: number
  numerator: number | null
  denominator: number | null
}

function unavailable(): never {
  throw new Error('REPORT_NOT_FOUND')
}

type DescriptiveMeasure =
  | { label: string; unit: 'items'; numerator: number; denominator: number }
  | { label: string; unit: 'perSecond' | 'perMinute'; value: number }

type NativeTaskProjection = {
  taskId: CognitiveAbilityTaskId
  label: string
  state: 'not_available' | 'pending_rating' | 'incomplete' | 'descriptive'
  numerator?: number | null
  denominator?: number | null
  validTrials?: number | null
  plannedTrials?: number
  limited?: boolean
  protocolVersion?: string
  formVersion?: string
  bankVersion?: string
  assessorMode?: string
  deviceMode?: string
  responseTimeMedianMs?: number | null
  measures?: DescriptiveMeasure[]
}

function numberMetric(input: unknown): number | null {
  if (input === null || input === undefined) return null
  if (typeof input !== 'number' || !Number.isFinite(input) || input < 0) return unavailable()
  return input
}

function countMetric(input: unknown): number | null {
  const value = numberMetric(input)
  if (value !== null && !Number.isSafeInteger(value)) return unavailable()
  return value
}

const isAuditoryPair = (task: CognitiveAbilityTaskId, testType: string) => task === 'T12' && testType === 'ecab_auditorydigitpair'

const describedMeasures: Partial<Record<CognitiveAbilityTaskId, readonly {
  label: string; primary: string; denominator?: string; unit: DescriptiveMeasure['unit']
}[]>> = {
  T19: [{ label: '编码速度', primary: 'correctPerMinute', unit: 'perMinute' }],
  T20: [{ label: '搜索速度', primary: 'correctPerMinute', unit: 'perMinute' }],
  T21: [
    { label: '规则图版命中', primary: 'regularHits', denominator: 'regularTargets', unit: 'items' },
    { label: '随机图版命中', primary: 'randomHits', denominator: 'randomTargets', unit: 'items' },
  ],
  T22: [
    { label: '第一图版命名速度', primary: 'firstNamingRate', unit: 'perSecond' },
    { label: '第二图版命名速度', primary: 'secondNamingRate', unit: 'perSecond' },
  ],
  T23: [
    { label: '第一图版命名速度', primary: 'firstNamingRate', unit: 'perSecond' },
    { label: '第二图版命名速度', primary: 'secondNamingRate', unit: 'perSecond' },
  ],
  T24: [
    { label: '延迟回忆', primary: 'delayedCorrect', denominator: 'delayedValid', unit: 'items' },
    { label: '再认', primary: 'recognitionCorrect', denominator: 'recognitionValid', unit: 'items' },
  ],
}

function scorePair(numerator: number | null, denominator: number | null): [number | null, number | null] {
  if (numerator === null && denominator === null) return [null, null]
  if (numerator === null || denominator === null || denominator <= 0 || numerator > denominator) return unavailable()
  return [numerator, denominator]
}

function describeMeasures(
  taskId: CognitiveAbilityTaskId, metrics: Record<string, unknown>, mayShow: (key: string) => boolean,
): DescriptiveMeasure[] {
  return (describedMeasures[taskId] ?? []).flatMap<DescriptiveMeasure>(basis => {
    if (!mayShow(basis.primary)) return []
    if (basis.unit !== 'items') {
      const value = numberMetric(metrics[basis.primary])
      return value === null ? [] : [{ label: basis.label, unit: basis.unit, value }]
    }
    if (!basis.denominator || !mayShow(basis.denominator)) return []
    const [numerator, denominator] = scorePair(countMetric(metrics[basis.primary]), countMetric(metrics[basis.denominator]))
    return numerator === null || denominator === null ? [] : [{ label: basis.label, unit: 'items', numerator, denominator }]
  })
}

export function projectCognitiveAbilityNativeFinal(input: {
  plan: CompositePublicationPlanV1
  final: LoadedCompositeFinalFacts
  authorization: NativeReportAuthorization
  reviewedScores?: ReadonlyMap<string, ReviewedTaskScore>
}) {
  const { plan, final, authorization } = input
  if (final.meta.attemptId !== authorization.attemptId || final.meta.attemptEpoch !== authorization.attemptEpoch
    || final.meta.organizationId !== authorization.organizationId || final.meta.compositeId !== plan.compositeId
    || final.facts.publicationHash !== plan.publicationHash || final.facts.slotSetHash !== plan.slotSetHash) return unavailable()

  const declared = plan.slots.flatMap(slot => {
    if (slot.unitType !== 'COGNITIVE') return []
    const binding = parseFrozenCognitiveAbilityBinding(slot.sessionSnapshot.cognitiveAbilityBinding)
    return binding ? [{ slot, binding }] : []
  })
  const identity = declared[0]?.binding
  if (!identity || !authorization.permittedSlotKeys.size
    || declared.some(({ binding }) => binding.productId !== identity.productId
      || binding.batteryVersion !== identity.batteryVersion || binding.ageBand !== identity.ageBand)) return unavailable()

  const seen = new Set<CognitiveAbilityTaskId>()
  const tasks = declared.flatMap<NativeTaskProjection>(({ slot, binding }) => {
    if (!authorization.permittedSlotKeys.has(slot.slotKey)) return []
    const taskId = binding.taskId
    const profile = binding.assignedConfigIdentity
    const pair = isAuditoryPair(taskId, profile.testType)
    const ids: CognitiveAbilityTaskId[] = pair ? ['T12', 'T13'] : [taskId]
    if (ids.some(id => seen.has(id))) return unavailable()
    ids.forEach(id => seen.add(id))
    const label = cognitiveAbilityTaskLabels[taskId]
    const fact = final.facts.units[slot.slotKey]
    if (!fact) return ids.map(id => ({ taskId: id, label: cognitiveAbilityTaskLabels[id], state: 'not_available' as const }))
    if (fact.unitType !== 'COGNITIVE' || fact.itemId !== slot.itemId || fact.testType !== profile.testType
      || fact.configVersion !== profile.configVersion || fact.engineVersion !== profile.engineVersion
      || fact.scoringVersion !== profile.scoringVersion || fact.profile !== profile.profile
      || fact.protocolSignature !== binding.protocolVersion.sha256) return unavailable()
    const isProfessional = authorization.audience === 'professional'
    const scope = authorization.permittedMetricsBySlot
    const mayShow = (key: string) => !scope || scope.get(slot.slotKey)?.has(key) === true
    const context = isProfessional ? {
      protocolVersion: binding.protocolVersion.version,
      formVersion: binding.formVersion.version,
      bankVersion: binding.bankVersion.version,
      assessorMode: binding.assessorMode,
      deviceMode: binding.deviceMode,
    } : {}
    const rawPending = countMetric(fact.metrics.pendingItems) ?? 0
    const reviewed = input.reviewedScores?.get(slot.slotKey)
    if (reviewed && (rawPending === 0 || authorization.audience !== 'professional' || !mayShow('numerator') || !mayShow('denominator')
      || reviewed.bindingHash !== binding.bindingHash || reviewed.taskId !== binding.taskId)) return unavailable()
    const hasReviewedScore = reviewed?.status === 'VALID' && reviewed.pendingItems === 0
    const metrics = hasReviewedScore ? { ...fact.metrics, pendingItems: 0,
      validItems: reviewed.validItems, numerator: reviewed.numerator, denominator: reviewed.denominator } : fact.metrics
    const pending = countMetric(metrics.pendingItems) ?? 0
    const plannedTotal = binding.itemIds.length
    if (rawPending > plannedTotal || pending > plannedTotal) return unavailable()
    const shownPending = pending > 0 && mayShow('pendingItems')
    if (pair) {
      const sections = [
        { id: 'T12' as const, keys: ['forwardNumerator', 'forwardDenominator', 'forwardPlanned'] },
        { id: 'T13' as const, keys: ['backwardNumerator', 'backwardDenominator', 'backwardPlanned'] },
      ]
      const planned = sections.map(({ keys }) => countMetric(metrics[keys[2]]))
      if (planned.some(count => count === null || count <= 0)
        || planned.reduce<number>((total, count) => total + count!, 0) !== plannedTotal) return unavailable()
      const pairedValid = sections.reduce((total, { keys }) => total + (countMetric(metrics[keys[1]]) ?? 0), 0)
      if (countMetric(metrics.validItems) !== pairedValid || pairedValid + pending > plannedTotal) return unavailable()
      return sections.map(({ id, keys: [numKey, denomKey] }, index) => {
        const showScore = mayShow(numKey) && mayShow(denomKey)
        const [numerator, denominator] = scorePair(countMetric(metrics[numKey]), countMetric(metrics[denomKey]))
        const count = planned[index]!
        if (denominator !== null && denominator > count) return unavailable()
        return {
          taskId: id, label: cognitiveAbilityTaskLabels[id], ...context,
          state: shownPending ? 'pending_rating' as const : !showScore ? 'not_available' as const
            : numerator === null ? 'incomplete' as const : 'descriptive' as const,
          numerator: pending || !showScore ? null : numerator,
          denominator: pending || !showScore ? null : denominator,
          validTrials: mayShow(denomKey) ? denominator ?? 0 : null,
          plannedTrials: count,
          limited: !showScore || denominator === null || denominator / count < 0.8 || fact.quality.state !== 'interpretable',
        }
      })
    }
    const isMatrix = taskId === 'T07' || taskId === 'R01' || taskId === 'R02'
    const validKey = isMatrix ? 'valid' : 'validItems'
    const numeratorKey = isMatrix ? 'correct' : 'numerator'
    const denominatorKey = isMatrix ? 'valid' : 'denominator'
    const valid = countMetric(metrics[validKey])
    const raw = isMatrix ? countMetric(metrics[numeratorKey]) : numberMetric(metrics[numeratorKey])
    const [numerator, denominator] = scorePair(raw,
      isMatrix && raw === null ? null : numberMetric(metrics[denominatorKey]))
    if ((valid !== null && valid + pending > plannedTotal) || (numerator !== null && valid === 0)) return unavailable()
    const phaseCounts = taskId === 'T24' ? ['delayedValid', 'recognitionValid'].map(key => countMetric(metrics[key])) : []
    if (phaseCounts.some(count => count !== null && count > plannedTotal)) return unavailable()
    const incompleteAssociation = phaseCounts.some(count => count === null || count / plannedTotal < 0.8)
    const showScore = mayShow(numeratorKey) && mayShow(denominatorKey)
    const measures = pending ? [] : describeMeasures(taskId, metrics, mayShow)
    const showResults = (showScore && numerator !== null) || measures.length > 0
    const timeKey = isMatrix ? 'medianRtMs' : 'medianMs'
    const unreviewedLimit = fact.quality.state !== 'interpretable'
      && (!hasReviewedScore || Object.entries(fact.quality.flags ?? {}).some(([key, flag]) => key !== 'pending' && flag === true))
    return [{
      taskId, label, ...context,
      state: shownPending ? 'pending_rating' as const : pending ? 'not_available' as const
        : showResults ? 'descriptive' as const : showScore ? 'incomplete' as const : 'not_available' as const,
      numerator: pending || !showScore ? null : numerator,
      denominator: pending || !showScore ? null : denominator,
      validTrials: mayShow(validKey) ? valid : null,
      plannedTrials: plannedTotal,
      limited: !showResults || valid === null || valid / plannedTotal < 0.8 || incompleteAssociation || unreviewedLimit,
      ...(measures.length ? { measures } : {}),
      ...(isProfessional ? { responseTimeMedianMs: mayShow(timeKey) ? numberMetric(metrics[timeKey]) : null } : {}),
    }]
  })
  if (!tasks.length) return unavailable()
  const expectedTaskCount = declared.reduce((count, { binding }) => count
    + (isAuditoryPair(binding.taskId, binding.assignedConfigIdentity.testType) ? 2 : 1), 0)
  return {
    schemaVersion: 1 as const,
    title: '本次认知任务表现',
    productId: identity.productId, batteryVersion: identity.batteryVersion, ageBand: identity.ageBand,
    audience: authorization.audience, referenceMode: 'none' as const, standardScore: null, percentile: null,
    abilityLevel: null, iq: null, composite: null, tasks,
    complete: tasks.length === expectedTaskCount && tasks.every(task => task.state === 'descriptive' && !task.limited),
    interpretation: identity.productId === 'ENMR'
      ? '本报告描述本次图形推理任务中的有效表现。'
      : '每项结果描述本次有效作答，缺失和无效作答不计入得分。',
    activities: identity.productId === 'ENMR'
      ? ['试着说出自己找到图形规律的步骤。', '用不同的纸面图案练习对比位置、数量和形状。']
      : ['用自己的话解释两件物品的共同点。', '用拼图练习分解图形和检查组合结果。'],
  }
}

/** The optional review callback belongs to an already-authorized professional
 * reader. Reviews only supply verified derived facts and do not alter FINAL. */
export async function readCognitiveAbilityNativeFinalReport(db: CompositeFinalDb, input: {
  plan: CompositePublicationPlanV1
  authorization: NativeReportAuthorization
  deriveReview?: (slotKey: string) => Promise<ReviewedTaskScore | null>
}) {
  const { plan, authorization, deriveReview } = input
  const final = await readCompositeFinalFacts(db, authorization)
  if (!final) return unavailable()
  const report = projectCognitiveAbilityNativeFinal({ plan, authorization, final })
  if (authorization.audience !== 'professional' || !deriveReview) return report

  const reviewedScores = new Map<string, ReviewedTaskScore>()
  for (const slot of plan.slots) {
    const allowed = authorization.permittedMetricsBySlot?.get(slot.slotKey)
    const fact = final.facts.units[slot.slotKey]
    if (slot.unitType !== 'COGNITIVE' || !authorization.permittedSlotKeys.has(slot.slotKey)
      || !allowed?.has('numerator') || !allowed.has('denominator') || fact?.unitType !== 'COGNITIVE'
      || (countMetric(fact.metrics.pendingItems) ?? 0) === 0) continue
    const task = slot.sessionSnapshot.cognitiveAbilityBinding?.taskId
    if (task !== 'T01' && task !== 'T02' && task !== 'T03' && task !== 'T04') continue
    const reviewed = await deriveReview(slot.slotKey)
    if (reviewed) reviewedScores.set(slot.slotKey, reviewed)
  }
  return reviewedScores.size ? projectCognitiveAbilityNativeFinal({ plan, authorization, final, reviewedScores }) : report
}
