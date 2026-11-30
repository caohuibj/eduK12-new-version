import { z } from 'zod'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(9), z.literal(18), z.literal(27)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
export const trialSchema = z
  .object({
    itemId: z.string().regex(/^(rime|tone|onset)-0[1-9]$/),
    response: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable(),
    input: z.enum(['keyboard', 'touch', 'pointer', 'assistive']).nullable(),
    responseMs: z.number().finite().nonnegative().nullable(),
    completedPlays: z.number().int().min(0).max(2),
    interrupted: z.boolean(),
    audible: z.boolean(),
    homeSpeech: z.enum(['mandarin', 'mixed', 'other', 'unspecified']),
    pinyin: z.enum(['not-yet', 'learning', 'familiar', 'unspecified']),
  })
  .strict()
  .refine(
    (r) =>
      (r.response !== null) === (r.input !== null) &&
      (r.response !== null) === (r.responseMs !== null) &&
      (r.response === null || (r.completedPlays > 0 && r.audible && !r.interrupted)) &&
      r.audible === (r.response !== null),
    { message: 'Response requires a fully played audible clip.' },
  )
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
