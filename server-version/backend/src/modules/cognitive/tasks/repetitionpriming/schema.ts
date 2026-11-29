import { z } from 'zod'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(12), z.literal(24), z.literal(36)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
const study = z
  .object({
    stage: z.literal('study'),
    itemId: z.string().min(1).max(24),
    visibleMs: z.number().int().nonnegative().max(86400000),
    maxGapMs: z.number().int().nonnegative().max(86400000),
    interrupted: z.boolean(),
    judgment: z.enum(['yes', 'no']).nullable(),
  })
  .strict()
  .refine((r) => !r.interrupted || r.judgment === null)
const test = z
  .object({
    stage: z.literal('test'),
    itemId: z.string().min(1).max(24),
    interrupted: z.boolean(),
    choice: z.number().int().min(-1).max(3).nullable(),
  })
  .strict()
  .refine((r) => !r.interrupted || r.choice === null)
export const trialSchema = z.union([study, test])
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
