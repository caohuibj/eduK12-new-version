import { z } from 'zod'
export const configSchema = z.object({
  totalTrials: z.union([z.literal(16), z.literal(32), z.literal(48)]), stimulusSetVersion: z.literal('dots-grid-v1'),
  report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
}).strict()
export const trialSchema = z.object({
  itemId: z.string().min(1).max(120), answerIndex: z.number().int().min(0).max(2).nullable(), interrupted: z.boolean(),
}).strict()
export type QuantityConfig = z.infer<typeof configSchema>
export type QuantityRecord = z.infer<typeof trialSchema>
