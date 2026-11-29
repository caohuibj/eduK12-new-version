import { z } from 'zod'
import { responses } from './protocol'

export const configSchema = z.object({
  totalTrials: z.union([z.literal(10), z.literal(20), z.literal(30)]),
  stimulusSetVersion: z.literal('proper-fractions-v1'),
  report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
}).strict()
const component = z.number().int().min(1).max(12)
const fraction = z.tuple([component, component]).refine(([n, d]) => n < d, 'Expected a positive proper fraction')
export const trialSchema = z.object({
  itemId: z.string().min(1).max(50), left: fraction, right: fraction,
  answer: z.enum(responses).nullable(), interrupted: z.boolean(),
}).strict()

export type FractionConfig = z.infer<typeof configSchema>
export type FractionRecord = z.infer<typeof trialSchema>
