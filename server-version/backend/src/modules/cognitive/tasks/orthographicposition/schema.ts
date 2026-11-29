import { z } from 'zod'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(8), z.literal(16), z.literal(24)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
export const trialSchema = z
  .object({
    itemId: z.string().min(1).max(200),
    choice: z.number().int().min(0).max(1).nullable(),
    responseMs: z.number().finite().nonnegative().nullable(),
    input: z.enum(['keyboard', 'touch', 'pointer', 'assistive']).nullable(),
    interrupted: z.boolean(),
  })
  .strict()
  .refine(
    (r) =>
      (r.responseMs === null || r.choice !== null) &&
      (r.choice !== null) === (r.input !== null) &&
      (!r.interrupted || r.choice === null),
    { message: 'An answer requires an observed input in an uninterrupted item.' },
  )
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
