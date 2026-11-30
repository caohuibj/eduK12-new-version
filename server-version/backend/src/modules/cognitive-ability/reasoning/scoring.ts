import { z } from 'zod'
import { canonicalHash } from '../../assessment-runtime/canonical'
import {
  normalizeReasoningText, reasoningAnswerSchemas, reasoningTaskIdSchema, validateReasoningItem,
  type ReasoningItem, type ReasoningTaskId,
} from './items'

const id = z.string().min(1).max(160)
const missingReason = z.enum(['NOT_PRESENTED', 'TECHNICAL_INTERRUPTION', 'REFUSED', 'DID_NOT_HEAR', 'PROTOCOL_DEVIATION'])
const count = z.number().int().min(0).max(100_000)
const recorded = {
  itemId: id, durationMs: z.number().int().min(0).max(86_400_000).optional(), repeated: z.boolean().default(false),
  construction: z.object({ moves: count, undos: count }).strict().optional(),
}
export const reasoningObservationSchema = z.discriminatedUnion('status', [
  z.object({ ...recorded, status: z.literal('ANSWER'), answer: z.unknown() }).strict(),
  z.object({ ...recorded, status: z.literal('UNKNOWN') }).strict(),
  z.object({ ...recorded, status: z.literal('MISSING'), reason: missingReason }).strict(),
])
export type ReasoningObservationInput = z.input<typeof reasoningObservationSchema>

const rating = z.object({ raterId: id, points: z.union([z.literal(0), z.literal(1), z.literal(2)]) }).strict()
const reviewBinding = {
  itemId: id, artifactHash: z.string().regex(/^[a-f0-9]{64}$/), rubricVersion: id,
}
export const reasoningReviewSchema = z.discriminatedUnion('kind', [
  z.object({
    ...reviewBinding, kind: z.literal('BLIND'), first: rating.optional(), second: rating.optional(), third: rating.optional(),
  }).strict(),
  z.object({
    ...reviewBinding, kind: z.literal('FACT'), raterId: id, points: z.union([z.literal(0), z.literal(1)]),
  }).strict(),
])
type ReasoningReview = z.infer<typeof reasoningReviewSchema>
type ReasoningObservation = z.infer<typeof reasoningObservationSchema>
type Points = { points: number; available: number; matchedCells?: number; totalCells?: number }
type Result = Points | 'PENDING_REVIEW'
const maximumPoints = (item: ReasoningItem) =>
  item.taskId === 'T01' || item.taskId === 'T02' || item.taskId === 'T04' ? 2 : 1

export function reasoningReviewArtifact(item: ReasoningItem, raw: unknown) {
  const response = reasoningAnswerSchemas.text.parse(raw)
  let version: string
  switch (item.taskId) {
    case 'T01':
    case 'T02':
    case 'T04':
      version = item.rubric.rubricVersion
      break
    case 'T03':
      version = item.rubricVersion
      break
    default:
      throw new Error('Reasoning item does not use a rating rubric')
  }
  const content = { itemId: item.itemId, rubricVersion: version, response }
  return { ...content, artifactHash: canonicalHash(content) }
}

function verifiedReview(item: ReasoningItem, response: string, review: ReasoningReview) {
  const artifact = reasoningReviewArtifact(item, response)
  if (review.rubricVersion !== artifact.rubricVersion || review.artifactHash !== artifact.artifactHash)
    throw new Error('Rating does not match the frozen response and rubric')
  if (review.kind === 'FACT') {
    if (item.taskId !== 'T03') throw new Error('Expected an independent blind review')
    return review.points
  }
  if (maximumPoints(item) !== 2) throw new Error('Expected a fact-answer review')
  const raters = [review.first, review.second, review.third].flatMap(entry => entry ? [entry.raterId] : [])
  if (new Set(raters).size !== raters.length) throw new Error('Rating must come from distinct raters')
  if (review.third && (!review.first || !review.second || review.first.points === review.second.points))
    throw new Error('A third rating requires two disagreeing independent ratings')
  if (!review.first || !review.second) return null
  return review.first.points === review.second.points ? review.first.points : review.third?.points ?? null
}

function optionAnswer(answer: unknown, permitted: readonly { id: string }[], key: string) {
  const choice = reasoningAnswerSchemas.option.parse(answer)
  if (!permitted.some(option => option.id === choice)) throw new Error('Unknown reasoning response option')
  return choice === key
}

function rationalNumber(source: string) {
  const match = source.match(/^([+-]?)(?:(\d{1,12})\/(\d{1,12})|(\d{1,12})(?:\.(\d{1,12}))?)(.*)$/)
  if (!match) return null
  const [, sign, numerator, denominator, whole, decimals, unit] = match
  const bottom = denominator === undefined ? 10n ** BigInt(decimals?.length ?? 0) : BigInt(denominator)
  if (bottom === 0n) return null
  const top = BigInt(numerator ?? whole + (decimals ?? '')) * (sign === '-' ? -1n : 1n)
  return { top, bottom, unit }
}

function oralArithmeticCorrect(item: Extract<ReasoningItem, { taskId: 'T10' }>, raw: unknown) {
  const normalized = normalizeReasoningText(reasoningAnswerSchemas.text.parse(raw))
    .replace(/\s/g, '').replace(/\u2212/g, '-').replace(/\u2044/g, '/')
    .replace(/^([+-]?)\.(?=\d)/, (_match, sign: string) => sign + '0.')
  const actual = rationalNumber(normalized)
  if (!actual) return false
  if (actual.unit ? !item.unit?.accepted.some(unit => normalizeReasoningText(unit).replace(/\s/g, '') === actual.unit) : item.unit?.required)
    return false
  const correct = rationalNumber(item.value)!
  return actual.top * correct.bottom === correct.top * actual.bottom
}

function answerPoints(item: ReasoningItem, answer: unknown, review?: ReasoningReview): Result {
  const binary = (correct: boolean): Points => ({ points: Number(correct), available: 1 })
  const human = (response: string): Result => {
    const points = review ? verifiedReview(item, response, review) : null
    return points === null ? 'PENDING_REVIEW' : { points, available: maximumPoints(item) }
  }
  if (review && maximumPoints(item) === 1 && item.taskId !== 'T03') throw new Error('Unexpected rating on objective response')
  switch (item.taskId) {
    case 'T01':
    case 'T02':
    case 'T04':
      return human(reasoningAnswerSchemas.text.parse(answer))
    case 'T03': {
      const response = reasoningAnswerSchemas.text.parse(answer)
      const normalized = normalizeReasoningText(response)
      if (item.acceptedAnswers.some(value => normalizeReasoningText(value) === normalized)) {
        if (review) throw new Error('Known facts do not enter synonym review')
        return binary(true)
      }
      if (item.incorrectAnswers.some(value => normalizeReasoningText(value) === normalized)) {
        if (review) throw new Error('Known facts do not enter synonym review')
        return binary(false)
      }
      return human(response)
    }
    case 'T05': {
      const grid = reasoningAnswerSchemas.placement.parse(answer)
      if (grid.length !== item.target.length || grid.some(cell => cell && !item.tiles.some(tile => tile.id === cell.tileId)))
        throw new Error('Invalid spatial construction grid')
      let matchedCells = 0
      grid.forEach((actual, index) => {
        const target = item.target[index]
        if (!actual || actual.tileId !== target.tileId) return
        const { distinctTurns } = item.tiles.find(tile => tile.id === actual.tileId)!
        matchedCells += Number(actual.turns % distinctTurns === target.turns % distinctTurns)
      })
      return { ...binary(matchedCells === item.target.length), matchedCells, totalCells: item.target.length }
    }
    case 'T06': {
      const choices = reasoningAnswerSchemas.choices.parse(answer)
      if (choices.length !== item.selectCount || new Set(choices).size !== choices.length
        || choices.some(choice => !item.parts.some(part => part.id === choice))) throw new Error('Invalid visual assembly response')
      return binary(choices.every(choice => item.correctIds.includes(choice)))
    }
    case 'T07':
    case 'T08':
      return binary(optionAnswer(answer, item.options, item.correctId))
    case 'T09': {
      const choices = reasoningAnswerSchemas.choices.parse(answer)
      if (choices.length !== item.rows.length || choices.some((id, row) => !item.rows[row].some(option => option.id === id)))
        throw new Error('Figural concepts require one response from each row')
      return binary(choices.every((id, index) => id === item.correctIds[index]))
    }
    case 'T10':
      return binary(oralArithmeticCorrect(item, answer))
    case 'T11':
      return item.question.kind === 'CLASSIFY'
        ? binary(reasoningAnswerSchemas.conclusion.parse(answer) === item.question.correct)
        : binary(optionAnswer(answer, item.question.options, item.question.correct))
  }
}

function itemCategory(item: ReasoningItem) {
  return 'category' in item ? item.category : item.taskId === 'T07' ? item.ruleFamily : null
}

function uniqueByItem<T extends { itemId: string }>(items: readonly T[], name: string) {
  const byId = new Map(items.map(item => [item.itemId, item]))
  if (byId.size !== items.length) throw new Error('Duplicate item in ' + name)
  return byId
}

export function scoreReasoningItems(input: {
  taskId: ReasoningTaskId
  /** Published bank on the server. This never comes from the participant response. */
  items: readonly unknown[]
  observations: readonly unknown[]
  /** Ratings loaded from the internal blind review service. */
  reviews?: readonly unknown[]
}) {
  const taskId = reasoningTaskIdSchema.parse(input.taskId)
  const items = uniqueByItem(input.items.map(validateReasoningItem), 'reasoning form')
  if (!items.size || [...items.values()].some(item => item.taskId !== taskId)) throw new Error('Reasoning form task mismatch')
  const observations = uniqueByItem(input.observations.map(value => reasoningObservationSchema.parse(value)), 'observations')
  const reviews = uniqueByItem((input.reviews ?? []).map(value => reasoningReviewSchema.parse(value)), 'ratings')
  if ([...observations.keys(), ...reviews.keys()].some(id => !items.has(id))) throw new Error('Unknown item in reasoning response')
  const categories = new Map<string, { valid: number; numerator: number; denominator: number }>()
  const missingReasons: Partial<Record<z.infer<typeof missingReason>, number>> = {}
  let numerator = 0
  let denominator = 0
  let pending = 0
  let validItems = 0
  let matchedCells = 0
  let totalCells = 0
  let repeats = 0
  let constructionEvents: { moves: number; undos: number } | null = null
  const durations: number[] = []
  for (const item of items.values()) {
    const observation: ReasoningObservation | undefined = observations.get(item.itemId)
    const review = reviews.get(item.itemId)
    if (review && observation?.status !== 'ANSWER') throw new Error('Cannot score a rating without an answer')
    if (observation?.construction && taskId !== 'T05') throw new Error('Unexpected construction observation')
    if (observation?.repeated) {
      if (!['T01', 'T02', 'T03', 'T04', 'T10'].includes(taskId)) throw new Error('Repeats are not allowed for this task')
      repeats++
    }
    if (!observation || observation.status === 'MISSING') {
      const reason = observation?.status === 'MISSING' ? observation.reason : 'NOT_PRESENTED'
      missingReasons[reason] = (missingReasons[reason] ?? 0) + 1
      continue
    }
    if (observation.construction) {
      constructionEvents ??= { moves: 0, undos: 0 }
      constructionEvents.moves += observation.construction.moves
      constructionEvents.undos += observation.construction.undos
    }
    const scored = observation.status === 'ANSWER'
      ? answerPoints(item, observation.answer, review) : { points: 0, available: maximumPoints(item) }
    if (scored === 'PENDING_REVIEW') {
      pending++
      continue
    }
    numerator += scored.points
    denominator += scored.available
    validItems++
    matchedCells += scored.matchedCells ?? 0
    totalCells += scored.totalCells ?? 0
    if (observation.durationMs !== undefined) durations.push(observation.durationMs)
    const category = itemCategory(item)
    if (category) {
      const values = categories.get(category) ?? { valid: 0, numerator: 0, denominator: 0 }
      categories.set(category, {
        valid: values.valid + 1, numerator: values.numerator + scored.points, denominator: values.denominator + scored.available,
      })
    }
  }
  const ordered = durations.sort((left, right) => left - right)
  const middle = Math.floor(ordered.length / 2)
  const medianMs = ordered.length === 0 ? null : ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2
  return {
    raw: {
      numerator,
      denominator,
      ratio: denominator ? numerator / denominator : null,
      byCategory: Object.fromEntries([...categories].filter(([, value]) => value.valid >= 6)),
      constructionEvents,
      constructionCells: totalCells ? { numerator: matchedCells, denominator: totalCells, ratio: matchedCells / totalCells } : null,
      medianMs,
      repeats,
    },
    scaled: null,
    quality: {
      status: pending > 0 ? 'PENDING_REVIEW' as const : validItems ? 'VALID' as const : 'MISSING' as const,
      validItems,
      pendingItems: pending,
      missingItems: items.size - validItems - pending,
      missingReasons,
    },
  }
}
