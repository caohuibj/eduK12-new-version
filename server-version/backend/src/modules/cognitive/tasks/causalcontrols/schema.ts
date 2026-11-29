import { z } from 'zod'
import { bankVersion, gradeBands } from './protocol'
export const configSchema = z
  .object({
    band: z.literal('primary'),
    bankVersion: z.literal(bankVersion),
    totalTrials: z.union([z.literal(4), z.literal(8), z.literal(12)]),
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
    itemId: z.string().regex(/^c(?:0[1-9]|1[0-2])$/),
    answers: z.tuple([option, option]),
    interrupted: z.boolean(),
  })
  .strict()
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
