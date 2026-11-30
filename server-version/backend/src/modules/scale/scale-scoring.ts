import {
  itemForCode,
  isScaleContentItem,
  responseSetForItem,
  scaleDefinitionSchema,
  type ScaleAggregation,
  type ScaleDefinitionV2,
  type ScaleItemDefinition,
  type ScaleMissingPolicy,
  type ScaleResponseOption,
  type ScaleResponseValue,
  type ScaleScoreDefinition,
  type ScaleTransform,
} from './scale-definition'
import { hasImmutableCanonicalValue, retainImmutableCanonicalValue } from '../assessment-runtime/canonical'
import { SPANE_SCORER_KEY, spane12BalanceScorer } from './packages/spane12-balance-scorer'
import { piq12TeacherScorerPlugin } from './packages/piq12-teacher-scorer'
import { sdqExtendedPaperResultPlugin, sdqPaperResultPlugin, sdqStudentImpactPlugin } from './packages/sdq-paper-student-scorers'
import { srqA32ScorerPlugin } from './packages/srq-a32-scorer'

/** A persisted answer. The response value is deliberately not a score. */
export interface ScaleAnswer {
  itemCode: string
  responseValue: ScaleResponseValue
  responseTimeMs?: number
  answeredAt?: string
  changeCount?: number
  /** Monotonic revision for this item; old encrypted rows default to zero. */
  revision?: number
}

export interface ScoredItem {
  itemCode: string
  responseValue: ScaleResponseValue
  baseScore: number
  score: number
  responseTimeMs?: number
  answeredAt?: string
  changeCount?: number
}

export type ScaleScoreStatus = 'calculated' | 'limited' | 'not_calculable'

export interface ScaleScoreRange {
  min: number
  max: number
}

export interface ScaleScoreValue {
  key: string
  type: ScaleScoreDefinition['type']
  label: string
  description?: string
  direction: ScaleScoreDefinition['direction']
  canonical: boolean
  displayPrecision: number
  value: number | null
  range: ScaleScoreRange | null
  expectedItems: string[]
  answeredItems: string[]
  status: ScaleScoreStatus
  prorated: boolean
}

export type ScaleQualityStatus = 'interpretable' | 'limited' | 'invalid'

export interface ScaleQuality {
  status: ScaleQualityStatus
  flags: Array<'missing_items' | 'insufficient_items' | 'score_not_calculable'>
}

export interface ScaleScoringOutput {
  itemScores: ScoredItem[]
  scores: ScaleScoreValue[]
  quality: ScaleQuality
}

export interface ScaleAnswerIssue {
  path: string
  message: string
}

export class ScaleAnswerValidationError extends Error {
  readonly issues: ScaleAnswerIssue[]

  constructor(issues: ScaleAnswerIssue[]) {
    super('量表回答不合法')
    this.name = 'ScaleAnswerValidationError'
    this.issues = issues
  }
}

export interface ScaleCustomScorerInput {
  definition: ScaleDefinitionV2
  answers: ScaleAnswer[]
  itemScores: ScoredItem[]
}

export interface ScaleCustomScorerOutput {
  scores: ScaleScoreValue[]
  quality?: ScaleQuality
}

export type ScaleCustomScorer = (input: ScaleCustomScorerInput) => ScaleCustomScorerOutput

const customScorerRegistry = new Map<string, ScaleCustomScorer>([
  [SPANE_SCORER_KEY, spane12BalanceScorer],
  [piq12TeacherScorerPlugin.key, piq12TeacherScorerPlugin.scorer],
  [srqA32ScorerPlugin.key, srqA32ScorerPlugin.scorer],
  [sdqExtendedPaperResultPlugin.key, sdqExtendedPaperResultPlugin.scorer],
  [sdqPaperResultPlugin.key, sdqPaperResultPlugin.scorer],
  [sdqStudentImpactPlugin.key, sdqStudentImpactPlugin.scorer],
])

export const registerScaleCustomScorer = (key: string, scorer: ScaleCustomScorer): void => {
  if (customScorerRegistry.has(key)) throw new Error(`Scale custom scorer already registered: ${key}`)
  customScorerRegistry.set(key, scorer)
}

export const unregisterScaleCustomScorer = (key: string): void => {
  customScorerRegistry.delete(key)
}

export const getScaleCustomScorerKeys = (): Set<string> => new Set(customScorerRegistry.keys())

const sameResponseValue = (left: ScaleResponseValue, right: ScaleResponseValue): boolean => (
  typeof left === typeof right && left === right
)

const responseValueKey = (value: ScaleResponseValue): string => `${typeof value}:${String(value)}`

const finite = (value: number): number => {
  if (!Number.isFinite(value)) throw new Error('计分结果必须是有限数字')
  return value
}

const rangeOf = (values: number[]): ScaleScoreRange => {
  if (values.length === 0) return { min: 0, max: 0 }
  return { min: Math.min(...values), max: Math.max(...values) }
}

const transformScore = (transform: ScaleTransform, baseScore: number, responseScores: number[]): number => {
  if (transform.type === 'identity') return finite(baseScore)
  if (transform.type === 'reverse') {
    const min = Math.min(...responseScores)
    const max = Math.max(...responseScores)
    return finite(min + max - baseScore)
  }
  const mapped = transform.values[String(baseScore)]
  if (mapped === undefined) throw new Error(`transform map 未覆盖基础分值：${baseScore}`)
  return finite(mapped)
}

const valuesForTransform = (transform: ScaleTransform, responseScores: number[]): number[] => (
  responseScores.map((score) => transformScore(transform, score, responseScores))
)

const aggregate = (
  values: Array<{ value: number; weight: number }>,
  aggregation: ScaleAggregation,
): number => {
  if (values.length === 0) throw new Error('没有可聚合的分值')
  const weightedTotal = values.reduce((total, entry) => total + entry.value * entry.weight, 0)
  const totalWeight = values.reduce((total, entry) => total + entry.weight, 0)
  if (aggregation === 'sum' || aggregation === 'weighted_sum') return finite(weightedTotal)
  if (aggregation === 'mean') return finite(values.reduce((total, entry) => total + entry.value, 0) / values.length)
  return finite(weightedTotal / totalWeight)
}

const aggregateRange = (
  ranges: Array<{ range: ScaleScoreRange; weight: number }>,
  aggregation: ScaleAggregation,
): ScaleScoreRange => {
  if (ranges.length === 0) return { min: 0, max: 0 }
  if (aggregation === 'sum' || aggregation === 'weighted_sum') {
    return {
      min: ranges.reduce((total, entry) => total + entry.range.min * entry.weight, 0),
      max: ranges.reduce((total, entry) => total + entry.range.max * entry.weight, 0),
    }
  }
  if (aggregation === 'mean') {
    return {
      min: ranges.reduce((total, entry) => total + entry.range.min, 0) / ranges.length,
      max: ranges.reduce((total, entry) => total + entry.range.max, 0) / ranges.length,
    }
  }
  const totalWeight = ranges.reduce((total, entry) => total + entry.weight, 0)
  return {
    min: ranges.reduce((total, entry) => total + entry.range.min * entry.weight, 0) / totalWeight,
    max: ranges.reduce((total, entry) => total + entry.range.max * entry.weight, 0) / totalWeight,
  }
}

const addFlag = (flags: ScaleQuality['flags'], flag: ScaleQuality['flags'][number]): void => {
  if (!flags.includes(flag)) flags.push(flag)
}

const policyFor = (definition: ScaleDefinitionV2, score: ScaleScoreDefinition): ScaleMissingPolicy => (
  score.missingPolicy ?? definition.scoring.defaultMissingPolicy
)

const expectedItemsFor = (definition: ScaleDefinitionV2, score: ScaleScoreDefinition): string[] => {
  if (score.source.type === 'items') return score.source.items.map((item) => item.itemCode)
  return score.source.scores.flatMap((component) => {
    const nested = definition.scoring.scores.find((candidate) => candidate.key === component.scoreKey)
    return nested ? expectedItemsFor(definition, nested) : []
  }).filter((itemCode, index, all) => all.indexOf(itemCode) === index)
}

const itemRanges = (definition: ScaleDefinitionV2): Map<string, ScaleScoreRange> => {
  const rules = new Map(definition.scoring.itemRules.map((rule) => [rule.itemCode, rule]))
  const output = new Map<string, ScaleScoreRange>()
  definition.items.forEach((item) => {
    if (!isScaleContentItem(item)) return
    const responseSet = responseSetForItem(definition, item)
    const baseScores = responseSet.options.map((option) => option.score)
    const rule = rules.get(item.itemCode)
    output.set(item.itemCode, rangeOf(valuesForTransform(rule?.transform ?? { type: 'identity' }, baseScores)))
  })
  return output
}

const scoreRangeFor = (
  definition: ScaleDefinitionV2,
  score: ScaleScoreDefinition,
  ranges: Map<string, ScaleScoreRange>,
  scoreRanges: Map<string, ScaleScoreRange>,
): ScaleScoreRange => {
  // A custom scorer may transform, centre, or branch on the responses. Its
  // output contract already checks this declared range for each result.
  if (definition.scoring.scorerKey && score.range) return { ...score.range }
  if (score.source.type === 'items') {
    return aggregateRange(score.source.items.map((item) => ({
      range: ranges.get(item.itemCode) ?? { min: 0, max: 0 },
      weight: item.weight,
    })), score.source.aggregation)
  }
  return aggregateRange(score.source.scores.map((component) => ({
    range: scoreRanges.get(component.scoreKey) ?? { min: 0, max: 0 },
    weight: component.weight,
  })), score.source.aggregation)
}

const normalizeAnswers = (answers: ScaleAnswer[] | Record<string, ScaleResponseValue>): ScaleAnswer[] => (
  Array.isArray(answers)
    ? answers
    : Object.entries(answers).map(([itemCode, responseValue]) => ({ itemCode, responseValue }))
)

interface CompiledScaleItemPlan {
  item: ScaleItemDefinition
  isContentItem: boolean
  optionByValueKey: Map<string, ScaleResponseOption> | null
  responseScores: number[]
  transform: ScaleTransform
}

interface CompiledScaleScoringPlan {
  parsed: ScaleDefinitionV2
  itemPlans: Map<string, CompiledScaleItemPlan>
  scoreRanges: Map<string, ScaleScoreRange>
  expectedItemsByScoreKey: Map<string, string[]>
}

const compiledScaleItemPlans = new WeakMap<ScaleDefinitionV2, Map<string, CompiledScaleItemPlan>>()
const compiledScaleScoringPlans = new WeakMap<ScaleDefinitionV2, CompiledScaleScoringPlan>()

const buildScaleItemPlans = (definition: ScaleDefinitionV2): Map<string, CompiledScaleItemPlan> => {
  const responseSetsByKey = new Map(definition.responseSets.map((set) => [set.key, set]))
  const rulesByItemCode = new Map((definition.scoring?.itemRules ?? []).map((rule) => [rule.itemCode, rule]))
  const plans = new Map<string, CompiledScaleItemPlan>()
  for (const item of definition.items) {
    const responseSet = responseSetsByKey.get(item.responseSetKey)
    let optionByValueKey: Map<string, ScaleResponseOption> | null = null
    let responseScores: number[] = []
    if (responseSet) {
      optionByValueKey = new Map<string, ScaleResponseOption>()
      responseScores = responseSet.options.map((option) => {
        const key = responseValueKey(option.value)
        if (!optionByValueKey!.has(key)) optionByValueKey!.set(key, option)
        return option.score
      })
    }
    const rule = rulesByItemCode.get(item.itemCode)
    plans.set(item.itemCode, {
      item,
      isContentItem: isScaleContentItem(item),
      optionByValueKey,
      responseScores,
      transform: rule?.transform ?? { type: 'identity' },
    })
  }
  return plans
}

const getCompiledScaleItemPlans = (definition: ScaleDefinitionV2): Map<string, CompiledScaleItemPlan> => {
  if (!hasImmutableCanonicalValue(definition)) return buildScaleItemPlans(definition)
  let cached = compiledScaleItemPlans.get(definition)
  if (!cached) {
    cached = buildScaleItemPlans(definition)
    compiledScaleItemPlans.set(definition, cached)
  }
  return cached
}

const validateAnswers = (
  definition: ScaleDefinitionV2,
  answers: ScaleAnswer[],
  precompiledItems?: Map<string, CompiledScaleItemPlan>,
): Map<string, ScaleAnswer> => {
  const issues: ScaleAnswerIssue[] = []
  const items = precompiledItems ?? getCompiledScaleItemPlans(definition)
  const answerByItem = new Map<string, ScaleAnswer>()

  answers.forEach((answer, index) => {
    const path = `answers.${index}`
    const itemPlan = items.get(answer.itemCode)
    if (!itemPlan) {
      issues.push({ path: `${path}.itemCode`, message: `题目不存在：${answer.itemCode}` })
      return
    }
    if (answerByItem.has(answer.itemCode)) {
      issues.push({ path: `${path}.itemCode`, message: `题目重复回答：${answer.itemCode}` })
      return
    }
    if (answer.responseTimeMs !== undefined && (!Number.isFinite(answer.responseTimeMs) || answer.responseTimeMs < 0)) {
      issues.push({ path: `${path}.responseTimeMs`, message: 'responseTimeMs 必须是非负有限数字' })
    }
    if (answer.changeCount !== undefined && (!Number.isInteger(answer.changeCount) || answer.changeCount < 0)) {
      issues.push({ path: `${path}.changeCount`, message: 'changeCount 必须是非负整数' })
    }
    if (!itemPlan.optionByValueKey) {
      responseSetForItem(definition, itemPlan.item)
      return
    }
    const matchedOption = itemPlan.optionByValueKey.get(responseValueKey(answer.responseValue))
    if (!matchedOption || !sameResponseValue(matchedOption.value, answer.responseValue)) {
      issues.push({ path: `${path}.responseValue`, message: `响应值不属于题目 ${answer.itemCode} 的响应集` })
    }
    answerByItem.set(answer.itemCode, answer)
  })

  if (issues.length > 0) throw new ScaleAnswerValidationError(issues)
  return answerByItem
}

const scoreItems = (
  definition: ScaleDefinitionV2,
  answers: Map<string, ScaleAnswer>,
  precompiledItems?: Map<string, CompiledScaleItemPlan>,
): ScoredItem[] => {
  const itemPlans = precompiledItems ?? getCompiledScaleItemPlans(definition)
  return definition.items.flatMap((item) => {
    const itemPlan = itemPlans.get(item.itemCode)
    if (!itemPlan || !itemPlan.isContentItem) return []
    const answer = answers.get(item.itemCode)
    if (!answer) return []
    if (!itemPlan.optionByValueKey) {
      responseSetForItem(definition, item)
      return []
    }
    const option = itemPlan.optionByValueKey.get(responseValueKey(answer.responseValue))
    if (!option || !sameResponseValue(option.value, answer.responseValue)) return []
    return [{
      itemCode: item.itemCode,
      responseValue: answer.responseValue,
      baseScore: option.score,
      score: transformScore(itemPlan.transform, option.score, itemPlan.responseScores),
      // Omit undefined optionals — canonicalHash rejects undefined keys (Bundle bridge).
      ...(answer.responseTimeMs === undefined ? {} : { responseTimeMs: answer.responseTimeMs }),
      ...(answer.answeredAt === undefined ? {} : { answeredAt: answer.answeredAt }),
      ...(answer.changeCount === undefined ? {} : { changeCount: answer.changeCount }),
    }]
  })
}

const makeScore = (
  definition: ScaleDefinitionV2,
  score: ScaleScoreDefinition,
  value: number | null,
  range: ScaleScoreRange | null,
  expectedItems: string[],
  answeredItems: string[],
  status: ScaleScoreStatus,
  prorated: boolean,
): ScaleScoreValue => ({
  key: score.key,
  type: score.type,
  label: score.label,
  ...(score.description === undefined ? {} : { description: score.description }),
  direction: score.direction,
  canonical: score.canonical,
  displayPrecision: score.displayPrecision,
  value,
  range: range ? { min: range.min, max: range.max } : null,
  expectedItems: [...expectedItems],
  answeredItems,
  status,
  prorated,
})

interface ScoreCalculation {
  value: number | null
  status: ScaleScoreStatus
  answeredItems: string[]
  prorated: boolean
}

const calculateItemScore = (
  definition: ScaleDefinitionV2,
  score: ScaleScoreDefinition,
  scoredItems: Map<string, ScoredItem>,
): ScoreCalculation => {
  if (score.source.type !== 'items') throw new Error('not an item score')
  const expectedItems = score.source.items.map((item) => item.itemCode)
  const present = score.source.items
    .map((entry) => ({ entry, scored: scoredItems.get(entry.itemCode) }))
  const answered = present.filter((entry) => entry.scored !== undefined) as Array<{ entry: { itemCode: string; weight: number }; scored: ScoredItem }>
  const policy = policyFor(definition, score)
  const missing = present.length - answered.length
  if (missing === 0) {
    return {
      value: aggregate(answered.map(({ entry, scored }) => ({ value: scored.score, weight: entry.weight })), score.source.aggregation),
      status: 'calculated',
      answeredItems: answered.map(({ entry }) => entry.itemCode),
      prorated: false,
    }
  }
  if (policy.type === 'complete_required') return { value: null, status: 'not_calculable', answeredItems: answered.map(({ entry }) => entry.itemCode), prorated: false }
  if (policy.type === 'source_defined') return { value: null, status: 'not_calculable', answeredItems: answered.map(({ entry }) => entry.itemCode), prorated: false }
  if (answered.length === 0) return { value: null, status: 'not_calculable', answeredItems: [], prorated: false }
  if (policy.type === 'prorate_if_min_answered' && answered.length < policy.minimumAnswered) {
    return { value: null, status: 'not_calculable', answeredItems: answered.map(({ entry }) => entry.itemCode), prorated: false }
  }
  const partialValue = aggregate(answered.map(({ entry, scored }) => ({ value: scored.score, weight: entry.weight })), score.source.aggregation)
  if (policy.type === 'prorate_if_min_answered') {
    const totalWeight = present.reduce((total, { entry }) => total + entry.weight, 0)
    const answeredWeight = answered.reduce((total, { entry }) => total + entry.weight, 0)
    const proratedValue = score.source.aggregation === 'mean' || score.source.aggregation === 'weighted_mean'
      ? partialValue
      : partialValue * totalWeight / answeredWeight
    return { value: finite(proratedValue), status: 'limited', answeredItems: answered.map(({ entry }) => entry.itemCode), prorated: true }
  }
  return { value: finite(partialValue), status: 'limited', answeredItems: answered.map(({ entry }) => entry.itemCode), prorated: false }
}

const calculateScore = (
  definition: ScaleDefinitionV2,
  score: ScaleScoreDefinition,
  scoredItems: Map<string, ScoredItem>,
  calculated: Map<string, ScaleScoreValue>,
  scoreRanges: Map<string, ScaleScoreRange>,
  precompiledExpectedItems?: string[],
): ScoreCalculation => {
  if (score.source.type === 'items') return calculateItemScore(definition, score, scoredItems)
  const expectedItems = precompiledExpectedItems ?? expectedItemsFor(definition, score)
  const sourceScores = score.source.scores
  const components = sourceScores.map((component) => calculated.get(component.scoreKey))
  const answeredItems = components
    .flatMap((component) => component?.answeredItems ?? [])
    .filter((itemCode, index, all) => all.indexOf(itemCode) === index)
  const available = components.flatMap((component, index) => {
    if (!component || component.value === null || component.status === 'not_calculable') return []
    return [{ component, entry: sourceScores[index] }]
  })
  const hasMissing = components.some((component) => !component || component.value === null || component.status !== 'calculated')
  const policy = policyFor(definition, score)
  if (!hasMissing) {
    const value = aggregate(available.map(({ component, entry }) => ({ value: component.value as number, weight: entry.weight })), score.source.aggregation)
    return {
      value,
      status: 'calculated',
      answeredItems,
      prorated: false,
    }
  }
  if (policy.type === 'complete_required' || policy.type === 'source_defined' || available.length === 0) {
    return {
      value: null,
      status: 'not_calculable',
      answeredItems,
      prorated: false,
    }
  }

  if (policy.type === 'prorate_if_min_answered' && answeredItems.length < policy.minimumAnswered) {
    return { value: null, status: 'not_calculable', answeredItems, prorated: false }
  }

  const value = aggregate(available.map(({ component, entry }) => ({ value: component.value as number, weight: entry.weight })), score.source.aggregation)
  if (policy.type === 'prorate_if_min_answered') {
    const totalWeight = sourceScores.reduce((total, component) => total + component.weight, 0)
    const answeredWeight = available.reduce((total, entry) => total + entry.entry.weight, 0)
    const proratedValue = score.source.aggregation === 'mean' || score.source.aggregation === 'weighted_mean'
      ? value
      : value * totalWeight / answeredWeight
    return { value: finite(proratedValue), status: 'limited', answeredItems, prorated: true }
  }
  return {
    value,
    status: 'limited',
    answeredItems: expectedItems.filter((itemCode) => answeredItems.includes(itemCode)),
    prorated: components.some((component) => component?.prorated === true),
  }
}

const isScaleScoreStatus = (value: unknown): value is ScaleScoreStatus => (
  value === 'calculated' || value === 'limited' || value === 'not_calculable'
)

const isQualityStatus = (value: unknown): value is ScaleQualityStatus => (
  value === 'interpretable' || value === 'limited' || value === 'invalid'
)

const validateCustomScorerOutput = (
  definition: ScaleDefinitionV2,
  output: ScaleCustomScorerOutput,
  fallbackQuality: ScaleQuality,
  expectedItemsByScoreKey?: Map<string, string[]>,
): ScaleScoringOutput => {
  if (!output || !Array.isArray(output.scores)) throw new Error('custom scorer 必须返回 scores 数组')

  const byKey = new Map<string, ScaleScoreValue>()
  output.scores.forEach((candidate) => {
    if (!candidate || typeof candidate.key !== 'string' || byKey.has(candidate.key)) {
      throw new Error('custom scorer 返回了重复或无效的 score key')
    }
    byKey.set(candidate.key, candidate)
  })

  const scorerScores = definition.scoring.scores.map((definitionScore) => {
    const candidate = byKey.get(definitionScore.key)
    if (!candidate) throw new Error(`custom scorer 缺少 score：${definitionScore.key}`)
    if (candidate.value !== null && (!Number.isFinite(candidate.value) || typeof candidate.value !== 'number')) {
      throw new Error(`custom scorer 的 ${definitionScore.key} value 必须是有限数字或 null`)
    }
    if (!isScaleScoreStatus(candidate.status)) throw new Error(`custom scorer 的 ${definitionScore.key} status 无效`)
    if (!Array.isArray(candidate.answeredItems) || candidate.answeredItems.some((itemCode) => typeof itemCode !== 'string')) {
      throw new Error(`custom scorer 的 ${definitionScore.key} answeredItems 无效`)
    }
    if (typeof candidate.prorated !== 'boolean') throw new Error(`custom scorer 的 ${definitionScore.key} prorated 无效`)

    const declaredRange = definitionScore.range
    if (!declaredRange) throw new Error(`custom scorer 的 ${definitionScore.key} 缺少声明范围`)
    if (!candidate.range
      || !Number.isFinite(candidate.range.min)
      || !Number.isFinite(candidate.range.max)
      || candidate.range.min !== declaredRange.min
      || candidate.range.max !== declaredRange.max) {
      throw new Error(`custom scorer 的 ${definitionScore.key} range 与 definition 不一致`)
    }

    const expectedItems = expectedItemsByScoreKey?.get(definitionScore.key) ?? expectedItemsFor(definition, definitionScore)
    const answerSet = new Set(candidate.answeredItems)
    if (candidate.answeredItems.some((itemCode) => !expectedItems.includes(itemCode))) {
      throw new Error(`custom scorer 的 ${definitionScore.key} answeredItems 超出 score 来源`)
    }
    return makeScore(
      definition,
      definitionScore,
      candidate.value,
      declaredRange,
      expectedItems,
      expectedItems.filter((itemCode) => answerSet.has(itemCode)),
      candidate.status,
      candidate.prorated,
    )
  })

  if (byKey.size !== scorerScores.length) throw new Error('custom scorer 返回了 definition 未声明的 score')
  const canonical = scorerScores.filter((score) => score.canonical)
  const derivedStatus: ScaleQualityStatus = canonical.some((score) => score.status === 'not_calculable')
    ? 'invalid'
    : canonical.some((score) => score.status === 'limited')
      ? 'limited'
      : 'interpretable'
  const quality = output.quality ?? fallbackQuality
  if (!isQualityStatus(quality.status) || !Array.isArray(quality.flags)) throw new Error('custom scorer 返回的 quality 无效')
  const allowedFlags = new Set<ScaleQuality['flags'][number]>(['missing_items', 'insufficient_items', 'score_not_calculable'])
  if (quality.flags.some((flag) => !allowedFlags.has(flag))) throw new Error('custom scorer 返回了未知 quality flag')
  if (quality.status !== derivedStatus) throw new Error('custom scorer 的 quality status 与 canonical score 不一致')

  return { itemScores: [], scores: scorerScores, quality: { status: quality.status, flags: [...new Set(quality.flags)] } }
}

const computeScoreRanges = (definition: ScaleDefinitionV2): Map<string, ScaleScoreRange> => {
  const ranges = itemRanges(definition)
  const scoreRanges = new Map<string, ScaleScoreRange>()
  const pending = new Set(definition.scoring.scores.map((score) => score.key))
  while (pending.size > 0) {
    let progressed = false
    definition.scoring.scores.forEach((score) => {
      if (!pending.has(score.key)) return
      if (score.source.type === 'scores' && score.source.scores.some((component) => !scoreRanges.has(component.scoreKey))) return
      scoreRanges.set(score.key, scoreRangeFor(definition, score, ranges, scoreRanges))
      pending.delete(score.key)
      progressed = true
    })
    if (!progressed) break
  }
  return scoreRanges
}

const cachedScoreRanges = new WeakMap<ScaleDefinitionV2, Map<string, ScaleScoreRange>>()

export const calculateScoreRanges = (definition: ScaleDefinitionV2): Map<string, ScaleScoreRange> => {
  if (!hasImmutableCanonicalValue(definition)) return computeScoreRanges(definition)
  let cached = compiledScaleScoringPlans.get(definition)?.scoreRanges ?? cachedScoreRanges.get(definition)
  if (!cached) {
    cached = computeScoreRanges(definition)
    cachedScoreRanges.set(definition, cached)
  }
  const cloned = new Map<string, ScaleScoreRange>()
  for (const [key, range] of cached.entries()) {
    cloned.set(key, { min: range.min, max: range.max })
  }
  return cloned
}

// Only reviewed implementations may run with optional, unscored supplemental fields.
const supplementalScorers = new Set<ScaleCustomScorer>([sdqStudentImpactPlugin.scorer, sdqExtendedPaperResultPlugin.scorer])

const assertNoScoredQualityItems = (parsed: ScaleDefinitionV2): void => {
  const supplemental = parsed.items.filter(item => !isScaleContentItem(item))
  if (!supplemental.length) return
  const excluded = new Set(supplemental.map(item => item.itemCode))
  const hasExcludedSource = parsed.scoring.scores.some(score =>
    score.source.type === 'items' && score.source.items.some(item => excluded.has(item.itemCode)))
  const scorerKey = parsed.scoring.scorerKey
  const scorer = scorerKey ? customScorerRegistry.get(scorerKey) : undefined
  const permitsSupplement = scorer && supplementalScorers.has(scorer)
    && supplemental.every(item => item.purpose === 'UNSCORED')
  if (hasExcludedSource || (scorerKey && !permitsSupplement)) {
    throw new Error(supplemental.some(item => item.purpose === 'UNSCORED') ? '不计分附加题不能纳入计分' : '质量题不能纳入计分')
  }
}

function scorerInputWithoutSupplement(input: ScaleCustomScorerInput): ScaleCustomScorerInput {
  const { definition, answers, itemScores } = input
  const items = definition.items.filter(isScaleContentItem)
  if (items.length === definition.items.length) return input
  const codes = new Set(items.map(item => item.itemCode))
  const sets = new Set(items.map(item => item.responseSetKey))
  return {
    definition: {
      ...definition, items,
      responseSets: definition.responseSets.filter(set => sets.has(set.key)),
      scoring: { ...definition.scoring, itemRules: definition.scoring.itemRules.filter(rule => codes.has(rule.itemCode)) },
    },
    answers: answers.filter(row => codes.has(row.itemCode)),
    itemScores,
  }
}

const buildScaleScoringPlan = (parsed: ScaleDefinitionV2): CompiledScaleScoringPlan => {
  assertNoScoredQualityItems(parsed)
  const itemPlans = getCompiledScaleItemPlans(parsed)
  const scoreRanges = cachedScoreRanges.get(parsed) ?? computeScoreRanges(parsed)
  const expectedItemsByScoreKey = new Map(
    parsed.scoring.scores.map((score) => [score.key, expectedItemsFor(parsed, score)]),
  )
  return { parsed, itemPlans, scoreRanges, expectedItemsByScoreKey }
}

const getCompiledScaleScoringPlan = (definitionInput: ScaleDefinitionV2): CompiledScaleScoringPlan => {
  if (!hasImmutableCanonicalValue(definitionInput)) {
    const parsed = scaleDefinitionSchema.parse(definitionInput)
    return buildScaleScoringPlan(parsed)
  }
  const existing = compiledScaleScoringPlans.get(definitionInput)
  if (existing) return existing
  const parsed = scaleDefinitionSchema.parse(definitionInput)
  retainImmutableCanonicalValue(parsed)
  const plan = buildScaleScoringPlan(parsed)
  compiledScaleScoringPlans.set(definitionInput, plan)
  compiledScaleScoringPlans.set(parsed, plan)
  compiledScaleItemPlans.set(definitionInput, plan.itemPlans)
  compiledScaleItemPlans.set(parsed, plan.itemPlans)
  cachedScoreRanges.set(definitionInput, plan.scoreRanges)
  cachedScoreRanges.set(parsed, plan.scoreRanges)
  return plan
}

export const scoreScale = (
  definitionInput: ScaleDefinitionV2,
  inputAnswers: ScaleAnswer[] | Record<string, ScaleResponseValue>,
): ScaleScoringOutput => {
  const { parsed, itemPlans, scoreRanges, expectedItemsByScoreKey } = getCompiledScaleScoringPlan(definitionInput)
  const answers = normalizeAnswers(inputAnswers)
  const answerByItem = validateAnswers(parsed, answers, itemPlans)
  const scoredItems = scoreItems(parsed, answerByItem, itemPlans)
  const scoredItemByCode = new Map(scoredItems.map((item) => [item.itemCode, item]))
  const calculated = new Map<string, ScaleScoreValue>()
  const flags: ScaleQuality['flags'] = []
  const pending = new Set(parsed.scoring.scores.map((score) => score.key))

  while (pending.size > 0) {
    let progressed = false
    parsed.scoring.scores.forEach((score) => {
      if (!pending.has(score.key)) return
      if (score.source.type === 'scores' && score.source.scores.some((component) => !calculated.has(component.scoreKey))) return
      const expectedItems = expectedItemsByScoreKey.get(score.key) ?? expectedItemsFor(parsed, score)
      const calculation = calculateScore(parsed, score, scoredItemByCode, calculated, scoreRanges, expectedItems)
      const range = scoreRanges.get(score.key) ?? null
      const result = makeScore(parsed, score, calculation.value, range, expectedItems, calculation.answeredItems, calculation.status, calculation.prorated)
      calculated.set(score.key, result)
      pending.delete(score.key)
      progressed = true
      if (calculation.answeredItems.length < expectedItems.length) addFlag(flags, 'missing_items')
      if (calculation.status === 'not_calculable') {
        addFlag(flags, 'score_not_calculable')
        const policy = policyFor(parsed, score)
        if (policy.type === 'prorate_if_min_answered') addFlag(flags, 'insufficient_items')
      }
    })
    if (!progressed) break
  }

  parsed.scoring.scores.forEach((score) => {
    if (!calculated.has(score.key)) {
      const expectedItems = expectedItemsByScoreKey.get(score.key) ?? expectedItemsFor(parsed, score)
      calculated.set(score.key, makeScore(parsed, score, null, scoreRanges.get(score.key) ?? null, expectedItems, [], 'not_calculable', false))
      addFlag(flags, 'score_not_calculable')
    }
  })

  const scores = parsed.scoring.scores.map((score) => calculated.get(score.key) as ScaleScoreValue)
  const canonicalScores = scores.filter((score) => score.canonical)
  const qualityStatus: ScaleQualityStatus = canonicalScores.some((score) => score.status === 'not_calculable')
    ? 'invalid'
    : canonicalScores.some((score) => score.status === 'limited')
      ? 'limited'
      : 'interpretable'

  if (parsed.scoring.scorerKey) {
    const scorer = customScorerRegistry.get(parsed.scoring.scorerKey)
    if (!scorer) throw new Error(`未注册的 scorerKey：${parsed.scoring.scorerKey}`)
    const input = { definition: parsed, answers, itemScores: scoredItems }
    const custom = scorer(supplementalScorers.has(scorer) ? scorerInputWithoutSupplement(input) : input)
    const validated = validateCustomScorerOutput(parsed, custom, { status: qualityStatus, flags }, expectedItemsByScoreKey)
    return { ...validated, itemScores: scoredItems }
  }

  return { itemScores: scoredItems, scores, quality: { status: qualityStatus, flags } }
}

/** Validate a sealed final submission with one item index. */
export const validateScaleAnswers = (definition: ScaleDefinitionV2, answers: ScaleAnswer[]): void => {
  validateAnswers(definition, answers)
}

/** Validate one answer before it is persisted by a runner. */
export const validateScaleAnswer = (
  definition: ScaleDefinitionV2,
  answer: ScaleAnswer,
): void => {
  validateAnswers(definition, [answer])
}

/** Return required definition items that are absent from the submitted answers. */
export const missingRequiredScaleItemCodes = (
  definition: ScaleDefinitionV2,
  answers: ReadonlyArray<Pick<ScaleAnswer, 'itemCode'>>,
): string[] => {
  const answeredItems = new Set(answers.map((answer) => answer.itemCode))
  return definition.items
    .filter((item) => item.required && !answeredItems.has(item.itemCode))
    .map((item) => item.itemCode)
}
