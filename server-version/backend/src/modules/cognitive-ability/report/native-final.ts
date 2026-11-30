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
}

function unavailable(): never {
  throw new Error('REPORT_NOT_FOUND')
}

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
}

function numberMetric(input: unknown): number | null {
  if (input === null || input === undefined) return null
  if (typeof input !== 'number' || !Number.isFinite(input) || input < 0) return unavailable()
  return input
}

export function projectCognitiveAbilityNativeFinal(input: {
  plan: CompositePublicationPlanV1
  final: LoadedCompositeFinalFacts
  authorization: NativeReportAuthorization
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
    if (seen.has(taskId)) return unavailable()
    seen.add(taskId)
    const label = cognitiveAbilityTaskLabels[taskId]
    const fact = final.facts.units[slot.slotKey]
    if (!fact) return [{ taskId, label, state: 'not_available' as const }]
    const profile = binding.assignedConfigIdentity
    if (fact.unitType !== 'COGNITIVE' || fact.itemId !== slot.itemId || fact.testType !== profile.testType
      || fact.configVersion !== profile.configVersion || fact.engineVersion !== profile.engineVersion
      || fact.scoringVersion !== profile.scoringVersion || fact.profile !== profile.profile
      || fact.protocolSignature !== binding.protocolVersion.sha256) return unavailable()
    const isMatrix = taskId === 'T07' || taskId === 'R01' || taskId === 'R02'
    const valid = numberMetric(isMatrix ? fact.metrics.valid : fact.metrics.validItems)
    const numerator = numberMetric(isMatrix ? fact.metrics.correct : fact.metrics.numerator)
    const denominator = isMatrix && numerator !== null ? valid : numberMetric(fact.metrics.denominator)
    const pending = numberMetric(fact.metrics.pendingItems) ?? 0
    if ((numerator !== null && denominator === null) || (numerator === null && denominator !== null)
      || (numerator !== null && (denominator! <= 0 || numerator > denominator!))
      || (valid !== null && valid > binding.itemIds.length)) return unavailable()
    const isProfessional = authorization.audience === 'professional'
    return [{
      taskId, label,
      state: pending > 0 ? 'pending_rating' as const : numerator === null ? 'incomplete' as const : 'descriptive' as const,
      numerator: pending ? null : numerator,
      denominator: pending ? null : denominator,
      validTrials: valid,
      plannedTrials: binding.itemIds.length,
      limited: valid === null || valid / binding.itemIds.length < 0.8 || fact.quality.state !== 'interpretable',
      ...(isProfessional ? {
        protocolVersion: binding.protocolVersion.version,
        formVersion: binding.formVersion.version,
        bankVersion: binding.bankVersion.version,
        assessorMode: binding.assessorMode,
        deviceMode: binding.deviceMode,
        responseTimeMedianMs: numberMetric(isMatrix ? fact.metrics.medianRtMs : fact.metrics.medianMs),
      } : {}),
    }]
  })
  if (!tasks.length) return unavailable()
  return {
    schemaVersion: 1 as const,
    title: '本次认知任务表现',
    productId: identity.productId, batteryVersion: identity.batteryVersion, ageBand: identity.ageBand,
    audience: authorization.audience, referenceMode: 'none' as const, standardScore: null, percentile: null,
    abilityLevel: null, iq: null, composite: null, tasks,
    complete: tasks.length === declared.length && tasks.every(task => task.state === 'descriptive' && !task.limited),
    interpretation: '每项结果描述本次有效作答，缺失和无效作答不计入得分。',
  }
}

/** Use after the existing report access service resolves this viewer's attempt,
 * audience and visible slots. This read never touches the encrypted raw field. */
export async function readCognitiveAbilityNativeFinalReport(db: CompositeFinalDb, input: {
  plan: CompositePublicationPlanV1
  authorization: NativeReportAuthorization
}) {
  const final = await readCompositeFinalFacts(db, input.authorization)
  if (!final) return unavailable()
  return projectCognitiveAbilityNativeFinal({ ...input, final })
}
