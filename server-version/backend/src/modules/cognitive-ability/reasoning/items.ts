import { z } from 'zod'
import {
  classifySetConclusion, findVisualAssemblies, possibleSetPremises, uniqueBalanceOption,
} from './material-math'

export const reasoningTaskIds = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10', 'T11'] as const
export const reasoningTaskIdSchema = z.enum(reasoningTaskIds)
export type ReasoningTaskId = z.infer<typeof reasoningTaskIdSchema>

const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/)
const text = (length: number) => z.string().trim().min(1).max(length)
const content = {
  itemId: identifier,
  prompt: text(1000),
}
const category = z.enum(['category', 'function', 'abstract'])
const rubric = z.object({
  rubricVersion: identifier,
  anchors: z.tuple([text(1600), text(1600), text(1600)]),
}).strict()
const coordinate = z.number().int().min(-24).max(24)
const point = z.union([z.tuple([coordinate, coordinate]), z.tuple([coordinate, coordinate, z.enum(['N', 'E', 'S', 'W'])])])
const grid = z.array(point).min(1).max(36)
const option = z.object({ id: identifier, assetId: identifier }).strict()
const tile = z.object({
  id: identifier,
  assetId: identifier,
  distinctTurns: z.union([z.literal(1), z.literal(2), z.literal(4)]),
}).strict()
const placement = z.object({ tileId: identifier, turns: z.number().int().min(0).max(3) }).strict()
const expression = z.record(identifier, z.number().int().min(1).max(24)).refine(
  entries => Object.keys(entries).length >= 1 && Object.keys(entries).length <= 3,
)
const premise = z.object({
  kind: z.enum(['SUBSET', 'INTERSECTS', 'DISJOINT', 'NOT_SUBSET']), left: identifier, right: identifier,
}).strict()
const conclusion = z.enum(['TRUE', 'FALSE', 'UNDETERMINED'])
const rational = z.string().regex(/^[+-]?(?:[0-9]{1,12}(?:\.[0-9]{1,12})?|[0-9]{1,12}\/[0-9]{1,12})$/)

export const reasoningItemSchema = z.discriminatedUnion('taskId', [
  z.object({ ...content, taskId: z.literal('T01'), category, rubric }).strict(),
  z.object({
    ...content, taskId: z.literal('T02'),
    category: z.enum(['noun', 'verb', 'abstract', 'picture-naming', 'picture-use']),
    imageAssetId: identifier.optional(), rubric,
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T03'), category: z.enum(['life', 'general', 'tools-culture']),
    rubricVersion: identifier, acceptedAnswers: z.array(text(100)).min(1).max(50),
    incorrectAnswers: z.array(text(100)).max(50).default([]),
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T04'), category: z.enum(['cause', 'rule', 'goal']),
    imageAssetId: identifier.optional(), rubric,
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T05'), size: z.union([z.literal(2), z.literal(3)]),
    targetAssetId: identifier, tiles: z.array(tile).min(1).max(16), target: z.array(placement).min(4).max(9),
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T06'), target: grid, parts: z.array(z.object({ id: identifier, cells: grid }).strict()).min(4).max(6),
    selectCount: z.union([z.literal(2), z.literal(3)]), correctIds: z.array(identifier).min(2).max(3),
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T07'), matrixItemId: identifier, matrixAssetId: identifier,
    ruleFamily: identifier, options: z.array(option).min(3).max(8), correctId: identifier,
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T08'), relations: z.array(z.object({ left: expression, right: expression }).strict()).min(1).max(3),
    target: expression, options: z.array(z.object({ id: identifier, expression }).strict()).min(3).max(6), correctId: identifier,
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T09'), category: z.enum(['class', 'function', 'relation']),
    rows: z.array(z.array(option.extend({ conceptIds: z.array(identifier).min(1).max(8) })).min(3).max(4)).min(2).max(3),
    correctIds: z.array(identifier).min(2).max(3),
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T10'), audioAssetId: identifier, softTimeSeconds: z.union([z.literal(30), z.literal(45), z.literal(60)]),
    category: z.enum(['facts', 'quantity', 'application']),
    value: rational, unit: z.object({ accepted: z.array(text(20)).min(1).max(10), required: z.boolean() }).strict().optional(),
  }).strict(),
  z.object({
    ...content, taskId: z.literal('T11'), category: z.enum(['set', 'conditional', 'multi-premise']),
    premises: z.array(premise).min(1).max(3),
    question: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('CLASSIFY'), proposition: premise, correct: conclusion }).strict(),
      z.object({ kind: z.literal('SELECT_TRUE'), options: z.array(z.object({ id: identifier, proposition: premise }).strict()).length(4), correct: identifier }).strict(),
    ]),
  }).strict(),
])

export type ReasoningItem = z.infer<typeof reasoningItemSchema>
const unique = (values: readonly string[]) => new Set(values).size === values.length
const ids = (options: readonly { id: string }[]) => options.map(value => value.id)
export const normalizeReasoningText = (value: string) => value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
const sameIds = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every(id => right.includes(id))

function figuralConceptKeys(item: Extract<ReasoningItem, { taskId: 'T09' }>): string[][] {
  const combinations = item.rows.reduce<string[][]>((selected, row) =>
    selected.flatMap(choice => row.map(option => [...choice, option.id])), [[]])
  return combinations.filter(choice => {
    const options = choice.map((id, row) => item.rows[row].find(option => option.id === id)!)
    return options[0].conceptIds.some(concept => options.every(option => option.conceptIds.includes(concept)))
  })
}

export function validateReasoningItem(raw: unknown): ReasoningItem {
  const item = reasoningItemSchema.parse(raw)
  let valid = true
  switch (item.taskId) {
    case 'T02':
      valid = Boolean(item.imageAssetId) === item.category.startsWith('picture-')
      break
    case 'T03':
      valid = unique([...item.acceptedAnswers, ...item.incorrectAnswers].map(normalizeReasoningText))
      break
    case 'T05':
      valid = unique(ids(item.tiles)) && item.target.length === item.size ** 2
        && item.target.every(cell => item.tiles.some(tile => tile.id === cell.tileId))
      break
    case 'T06': {
      const keys = findVisualAssemblies(item.target, item.parts, item.selectCount)
      valid = unique(ids(item.parts)) && unique(item.correctIds) && keys.length === 1 && sameIds(keys[0], item.correctIds)
      break
    }
    case 'T07':
      valid = unique(ids(item.options)) && item.options.some(option => option.id === item.correctId)
      break
    case 'T08':
      valid = unique(ids(item.options)) && uniqueBalanceOption(item.relations, item.target, item.options) === item.correctId
      break
    case 'T09': {
      const keys = figuralConceptKeys(item)
      valid = unique(ids(item.rows.flat())) && keys.length === 1 && keys[0].length === item.correctIds.length
        && keys[0].every((id, index) => id === item.correctIds[index])
      break
    }
    case 'T10':
      valid = !item.value.includes('/') || BigInt(item.value.split('/')[1]) > 0n
      break
    case 'T11': {
      if (!possibleSetPremises(item.premises)) {
        valid = false
        break
      }
      if (item.question.kind === 'CLASSIFY') {
        valid = classifySetConclusion(item.premises, item.question.proposition) === item.question.correct
        break
      }
      const correct = item.question.options.filter(option => classifySetConclusion(item.premises, option.proposition) === 'TRUE')
      valid = unique(ids(item.question.options)) && correct.length === 1 && correct[0].id === item.question.correct
      break
    }
  }
  if (!valid) throw new Error('Invalid reasoning material ' + item.itemId)
  return item
}

export function projectReasoningItem(item: ReasoningItem) {
  const base = { itemId: item.itemId }
  const prompted = { ...base, prompt: item.prompt }
  switch (item.taskId) {
    case 'T01':
    case 'T03':
      return { ...prompted, taskId: item.taskId }
    case 'T02':
    case 'T04':
      return { ...prompted, taskId: item.taskId, ...(item.imageAssetId && { imageAssetId: item.imageAssetId }) }
    case 'T05':
      return { ...prompted, taskId: item.taskId, size: item.size, targetAssetId: item.targetAssetId, tiles: item.tiles }
    case 'T06':
      return { ...prompted, taskId: item.taskId, target: item.target, parts: item.parts, selectCount: item.selectCount }
    case 'T07':
      return { ...prompted, taskId: item.taskId, matrixAssetId: item.matrixAssetId, options: item.options }
    case 'T08':
      return { ...prompted, taskId: item.taskId, relations: item.relations, target: item.target, options: item.options }
    case 'T09':
      return { ...prompted, taskId: item.taskId, rows: item.rows.map(row => row.map(({ id, assetId }) => ({ id, assetId }))) }
    case 'T10':
      return { ...base, taskId: item.taskId, audioAssetId: item.audioAssetId, softTimeSeconds: item.softTimeSeconds }
    case 'T11': {
      const question = item.question.kind === 'CLASSIFY'
        ? { kind: item.question.kind, proposition: item.question.proposition }
        : { kind: item.question.kind, options: item.question.options }
      return { ...prompted, taskId: item.taskId, premises: item.premises, question }
    }
  }
}

export const reasoningAnswerSchemas = {
  text: text(2000),
  option: identifier,
  choices: z.array(identifier).min(1).max(8),
  placement: z.array(placement.nullable()).min(4).max(9),
  conclusion,
}
