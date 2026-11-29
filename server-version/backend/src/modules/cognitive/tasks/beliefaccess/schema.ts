import { z } from 'zod'
import { bankVersion, gradeBands } from './protocol'
export const configSchema = z
  .object({
    band: z.enum(['lower', 'upper']),
    bankVersion: z.literal(bankVersion),
    totalTrials: z.union([z.literal(4), z.literal(6), z.literal(8)]),
    minimumGrade: z.number().int(),
    maximumGrade: z.number().int(),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
  .refine(
    (c) =>
      c.minimumGrade === gradeBands[c.band].minimumGrade &&
      c.maximumGrade === gradeBands[c.band].maximumGrade,
    'Frozen grade band differs',
  )
const option = z.number().int().min(0).max(2).nullable()
export const trialSchema = z
  .object({
    itemId: z.string().regex(/^[lh]0[1-8]$/),
    answers: z.tuple([
      option,
      option.refine((v) => v === null || v < 2),
      option.refine((v) => v === null || v < 2),
    ]),
    interrupted: z.boolean(),
  })
  .strict()
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
