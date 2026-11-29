import { z } from 'zod'
import { countTargets } from './protocol'

export const configSchema = z.object({
  totalTrials: z.union([z.literal(3), z.literal(6), z.literal(9)]),
  stimulusSetVersion: z.literal('circle-square-grid-v1'),
  report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
}).strict()
const numberOrSkip = z.number().int().min(2).max(7).nullable()
const mask = z.number().int().min(1).max(4094).refine(v => countTargets(v) >= 2 && countTargets(v) <= 7)
export const trialSchema = z.object({
  masks: z.array(mask).min(2).max(4),
  countAnswers: z.array(numberOrSkip).min(2).max(4),
  recallAnswers: z.array(numberOrSkip).min(2).max(4),
  interrupted: z.boolean(),
}).strict().refine(t => t.countAnswers.length === t.masks.length && t.recallAnswers.length === t.masks.length,
  { message: 'Counting span requires one count and one recall slot per screen; use null for an omission' })
export type CountingConfig = z.infer<typeof configSchema>
export type CountingRecord = z.infer<typeof trialSchema>
