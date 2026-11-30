import { z } from 'zod'

const id = z.string().regex(/^[A-Za-z0-9_-]+$/)
const text = z.string().min(1)
const itemHeader = z.object({ itemId: id, moduleId: id, type: text })
const choiceType = z.enum(['SINGLE_CHOICE', 'SINGLE_CHOICE_BINARY', 'SJT_SINGLE', 'SJT_SINGLE_CHOICE', 'SINGLE_CHOICE_PARTIAL'])
const confidenceValues = z.tuple([z.literal(25), z.literal(50), z.literal(75), z.literal(95)])

const choiceSchema = itemHeader.extend({
  type: choiceType, construct: text, stem: text, stimulus: text, targetSeconds: z.number().positive(),
  options: z.array(z.object({ optionId: id, text, score: z.number().int().min(0).max(3) })).length(4),
  maxScore: z.union([z.literal(1), z.literal(3)]), key: z.unknown(),
  confidencePrompt: text.optional(), confidenceValues: confidenceValues.optional(),
  confidenceAllowed: confidenceValues.optional(),
  confidence: z.object({ prompt: text, allowedValues: confidenceValues }).optional(),
})

export function parseChoiceItem(value: unknown) {
  const item = choiceSchema.parse(value)
  const binary = item.type === 'SINGLE_CHOICE' || item.type === 'SINGLE_CHOICE_BINARY'
  const ids = item.options.map(o => o.optionId)
  if (new Set(ids).size !== ids.length || ids.includes('DONT_KNOW') || ids.includes('UNABLE_TO_JUDGE')) {
    throw new Error(`Invalid option identities: ${item.itemId}`)
  }
  const max = binary ? 1 : 3
  if (item.maxScore !== max || Math.max(...item.options.map(o => o.score)) !== max) {
    throw new Error(`Invalid maximum: ${item.itemId}`)
  }
  if (binary) {
    const correct = item.options.filter(o => o.score === 1)
    if (correct.length !== 1 || correct[0].optionId !== item.key) throw new Error(`Invalid binary key: ${item.itemId}`)
  } else {
    const rawKey = item.type === 'SJT_SINGLE' ? z.object({ scores: z.unknown() }).parse(item.key).scores : item.key
    const key = z.record(z.string(), z.number().int()).parse(rawKey)
    if (Object.keys(key).length !== ids.length || item.options.some(o => key[o.optionId] !== o.score)) {
      throw new Error(`Invalid partial key: ${item.itemId}`)
    }
  }
  const prompt = item.confidencePrompt ?? item.confidence?.prompt
  const values = item.confidenceValues ?? item.confidenceAllowed ?? item.confidence?.allowedValues
  if (Boolean(values) !== Boolean(prompt) || (!binary && prompt)) throw new Error(`Invalid confidence: ${item.itemId}`)
  return { itemId: item.itemId, moduleId: item.moduleId, type: item.type, construct: item.construct,
    stem: item.stem, stimulus: item.stimulus, targetSeconds: item.targetSeconds, options: item.options,
    maxScore: item.maxScore, binary, confidencePrompt: prompt }
}
export type ChoiceItem = ReturnType<typeof parseChoiceItem>

export const bankEnvelope = z.object({
  schemaVersion: z.literal('1.0.0'), contentVersion: z.literal('1.0.0'), scoringVersion: z.literal('1.0.0'),
  reportVersion: z.literal('1.0.0'), audience: z.literal('ADULT_TEACHER'), purpose: z.literal('RESEARCH_AND_DEVELOPMENT'),
  studyEnabled: z.literal(false), bankId: id,
  modules: z.array(z.object({ moduleId: id, title: text, assignedCount: z.number().int().positive(), itemIds: z.array(id), materials: z.unknown().optional() })),
  items: z.array(itemHeader.passthrough()), practiceItems: z.array(z.unknown()).optional(),
})
