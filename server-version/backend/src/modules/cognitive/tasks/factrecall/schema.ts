import { z } from 'zod'
import { bankVersion, bands, normalizeAnswer } from './protocol'
export const configSchema = z
  .object({
    gradeBand: z.enum(['lower', 'middle', 'upper']),
    minimumGrade: z.number().int(),
    maximumGrade: z.number().int(),
    bankVersion: z.literal(bankVersion),
    totalTrials: z.union([z.literal(4), z.literal(8), z.literal(12)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
  .refine(
    (c) =>
      c.minimumGrade === bands[c.gradeBand].minimumGrade &&
      c.maximumGrade === bands[c.gradeBand].maximumGrade,
  )
export const trialSchema = z
  .object({
    itemId: z.string().regex(/^[lmu](0[1-9]|1[0-2])$/),
    text: z.string().max(48).nullable(),
    markedMs: z.number().finite().nonnegative().nullable(),
    elapsedMs: z.number().finite().nonnegative(),
    interrupted: z.boolean(),
  })
  .strict()
  .refine(
    (r) =>
      (r.markedMs === null || r.markedMs <= r.elapsedMs) &&
      (r.text === null || (r.markedMs !== null && !!normalizeAnswer(r.text))),
    'Invalid recall/typing order',
  )
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
