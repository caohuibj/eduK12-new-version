import { z } from 'zod'
import { material } from './protocol'
export const configSchema = z
  .object({
    totalTrials: z.literal(2),
    boutsPerVisit: z.union([z.literal(4), z.literal(6), z.literal(8)]),
    stimulusSetVersion: z.literal(material),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
export const trialSchema = z
  .object({
    visit: z.union([z.literal(1), z.literal(2)]),
    status: z.enum(['complete', 'interrupted', 'no_return']),
    intervalMs: z.number().int().nonnegative().nullable(),
    bouts: z
      .array(
        z
          .object({
            sequence: z.string().regex(/^[1-4]{5}$/),
            elapsed: z.number().int().min(0).max(60000),
            keys: z.array(z.tuple([z.number().int().min(0).max(20000), z.string().regex(/^[1-4]$/)])).max(240),
          })
          .strict(),
      )
      .max(8),
  })
  .strict()
export type Config = z.infer<typeof configSchema>
export type RecordRow = z.infer<typeof trialSchema>
