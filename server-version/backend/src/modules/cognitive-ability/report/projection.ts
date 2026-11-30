import type { CognitiveAbilityAgeBand, CognitiveAbilityProductId, CognitiveAbilityTaskId } from '../contract/manifest'
import { cognitiveAbilityProductSupportsTask } from '../contract/manifest'
import { readCognitiveAbilityTaskFacts, type CognitiveAbilityTaskFacts } from './facts'

const criticalFlags = new Set(['EXPOSURE_INTERRUPTED', 'DUPLICATE_RESPONSE', 'INTEGRITY_FAILURE', 'INSTRUCTION_NOT_MET'])
export const cognitiveAbilityTaskLabels: Record<CognitiveAbilityTaskId, string> = {
  T01: '概念概括', T02: '表达性词汇', T03: '一般事实回忆', T04: '实际情境解释',
  T05: '空间构造', T06: '视觉组合', T07: '矩阵规则推理', T08: '图形平衡',
  T09: '图形概念归类', T10: '听觉心算', T11: '集合关系推理', T12: '数字顺背',
  T13: '数字倒背', T14: '数字排序', T15: '字母数字重排', T16: '动态数字广度',
  T17: '视觉序列广度', T18: '空间整合', T19: '连续符号编码', T20: '多目标符号搜索',
  T21: '视觉划消', T22: '数量快速命名', T23: '字词快速命名', T24: '符号意义联结',
  R01: '图形矩阵选择', R02: '构造式图形矩阵', R03: '外部矩阵研究',
}

type ReportAudience = 'participant' | 'parent' | 'professional'
type ReportAccess = {
  attemptId: string
  audience: ReportAudience
  // Resolved by the existing participant/guardian/professional authorization service.
  authorizedAttemptId: string
  allowedBindingHashes: ReadonlySet<string>
}
type ReportContext = {
  productId: CognitiveAbilityProductId
  ageBand: CognitiveAbilityAgeBand
  reportVersion: string
  protocolVersion: string
  mode: string
  expectedTaskIds: readonly CognitiveAbilityTaskId[]
}

function median(sorted: number[]) {
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function describeTask({ facts }: CognitiveAbilityTaskFacts) {
  const plannedTrials = facts.trials.length
  const missing: Partial<Record<typeof facts.trials[number]['itemStatus'], number>> = {}
  const valid = facts.trials.filter(trial => {
    if (trial.itemStatus === 'VALID') return true
    missing[trial.itemStatus] = (missing[trial.itemStatus] ?? 0) + 1
    return false
  })
  const presented = facts.trials.filter(trial => trial.presentedAtMonotonic !== null).length
  const responseTimes = valid.flatMap(trial => trial.responseMs === null ? [] : [trial.responseMs]).sort((a, b) => a - b)
  const qualityFlags = [...new Set(facts.trials.flatMap(trial => trial.qualityFlags))].sort()
  const pending = Boolean(missing.PENDING_RATING)
  const usableScore = valid.length > 0 && !pending
    && (facts.unit !== 'correct_in_active_interval' || facts.activeDurationMs !== null)
  const numerator = usableScore ? valid.reduce((total, item) => total + item.rawPoints!, 0) : null
  const denominator = usableScore ? valid.reduce((total, item) => total + item.maxPoints, 0) : null
  const lowCompleteness = valid.length / plannedTrials < 0.8
  const midpoint = Math.floor(responseTimes.length / 2)
  const rt = responseTimes.length ? {
    medianMs: median(responseTimes),
    iqrMs: responseTimes.length >= 4
      ? median(responseTimes.slice(Math.ceil(responseTimes.length / 2))) - median(responseTimes.slice(0, midpoint))
      : null,
  } : null
  const byFamily = new Map<string, { points: number; possible: number; valid: number }>()
  if ((facts.taskId === 'T07' || facts.taskId.startsWith('R')) && usableScore) {
    const countedTemplates = new Set<string>()
    for (const trial of valid) {
      if (!trial.ruleFamily || countedTemplates.has(trial.familyId)) continue
      countedTemplates.add(trial.familyId)
      const family = byFamily.get(trial.ruleFamily) ?? { points: 0, possible: 0, valid: 0 }
      family.points += trial.rawPoints!
      family.possible += trial.maxPoints
      family.valid++
      byFamily.set(trial.ruleFamily, family)
    }
  }
  return {
    taskId: facts.taskId,
    label: cognitiveAbilityTaskLabels[facts.taskId],
    state: pending ? 'pending_rating' as const : usableScore ? 'descriptive' as const : 'incomplete' as const,
    plannedTrials,
    presented,
    validTrials: valid.length,
    numerator, denominator,
    accuracy: numerator !== null && denominator !== null ? numerator / denominator : null,
    unit: facts.unit,
    activeDurationMs: facts.activeDurationMs,
    limited: lowCompleteness || qualityFlags.some(flag => criticalFlags.has(flag)),
    missing,
    qualityFlags,
    responseTime: rt,
    byFamily: [...byFamily].filter(([, result]) => result.valid >= 6)
      .map(([ruleFamily, result]) => ({ ruleFamily, ...result })),
  }
}

export function projectCognitiveAbilityReport(input: {
  context: ReportContext
  access: ReportAccess
  evidence: readonly unknown[]
}) {
  const { context, access } = input
  if (!access.attemptId || access.attemptId !== access.authorizedAttemptId) throw new Error('REPORT_NOT_FOUND')
  const missing = new Set(context.expectedTaskIds)
  if (!missing.size || missing.size !== context.expectedTaskIds.length
    || context.expectedTaskIds.some(id => !cognitiveAbilityProductSupportsTask(context.productId, context.ageBand, id))) {
    throw new Error('REPORT_PLAN_INVALID')
  }
  const sources = new Map<string, CognitiveAbilityTaskId>()
  const taskFacts = new Map<CognitiveAbilityTaskId, ReturnType<typeof describeTask>>()
  for (const evidence of input.evidence) {
    const record = readCognitiveAbilityTaskFacts(evidence)
    const { taskId, bindingHash, sourceResultHash } = record.facts
    if (record.facts.attemptId !== access.attemptId || !access.allowedBindingHashes.has(bindingHash)) throw new Error('REPORT_NOT_FOUND')
    const existingTask = sources.get(sourceResultHash)
    const sharedChildProtocol = (existingTask === 'T12' && taskId === 'T13') || (existingTask === 'T13' && taskId === 'T12')
    if (!missing.delete(taskId) || (existingTask && !sharedChildProtocol)) throw new Error('REPORT_TASK_IDENTITY_MISMATCH')
    sources.set(sourceResultHash, taskId)
    taskFacts.set(taskId, describeTask(record))
  }
  const professional = access.audience === 'professional'
  return {
    schemaVersion: 1 as const,
    title: '本次认知任务表现',
    productId: context.productId,
    audience: access.audience,
    ageBand: context.ageBand,
    reportVersion: context.reportVersion,
    referenceMode: 'none' as const,
    complete: missing.size === 0 && [...taskFacts.values()].every(task => task.state === 'descriptive' && !task.limited),
    standardScore: null,
    percentile: null,
    abilityLevel: null,
    iq: null,
    composite: null,
    tasks: context.expectedTaskIds.map(taskId => {
      const task = taskFacts.get(taskId)
      if (!task) return { taskId, label: cognitiveAbilityTaskLabels[taskId], state: 'not_available' as const }
      const { qualityFlags, responseTime, byFamily, ...visible } = task
      return professional ? { ...visible, qualityFlags, responseTime, byFamily } : visible
    }),
    interpretation: context.productId === 'ENMR'
      ? '图形推理只代表本次任务表现，不能据此判断全面智力。'
      : '每项指标描述本次认知任务中的表现，缺失和无效作答不计入得分。',
    activities: access.audience === 'parent'
      ? ['一起说出两种物品有哪些共同点。', '用拼图练习分解图形和检查组合结果。']
      : ['尝试说出找到图形规律的步骤。', '复测时选用另一份经审核的表单。'],
    ...(professional ? { protocolVersion: context.protocolVersion, mode: context.mode } : {}),
  }
}

/** Group output counts distinct reportable subjects from an already scoped cohort. */
export function projectCognitiveAbilityGroup(rows: readonly {
  subjectKey: string
  taskId: CognitiveAbilityTaskId
  numerator: number | null
  denominator: number | null
}[]) {
  const cohorts = new Map<CognitiveAbilityTaskId, Map<string, number>>()
  for (const row of rows) {
    const { numerator, denominator } = row
    if (numerator === null || denominator === null) continue
    if (!row.subjectKey || !Number.isFinite(numerator) || !Number.isFinite(denominator)
      || numerator < 0 || denominator <= 0 || numerator > denominator) throw new Error('GROUP_RESULT_INVALID')
    const cohort = cohorts.get(row.taskId) ?? new Map<string, number>()
    if (cohort.has(row.subjectKey)) throw new Error('GROUP_DUPLICATE_SUBJECT')
    cohort.set(row.subjectKey, numerator / denominator)
    cohorts.set(row.taskId, cohort)
  }
  return [...cohorts].flatMap(([taskId, cohort]) => cohort.size < 10 ? [] : [{
    taskId, count: cohort.size,
    meanProportion: [...cohort.values()].reduce((sum, proportion) => sum + proportion, 0) / cohort.size,
  }])
}
