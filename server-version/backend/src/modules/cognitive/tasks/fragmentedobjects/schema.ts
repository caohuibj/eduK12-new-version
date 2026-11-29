import { z } from 'zod'
import { nameSyntax } from './protocol'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(6), z.literal(12), z.literal(18)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
export const trialSchema = z
  .object({
    itemId: z.string().regex(/^x(0[1-9]|1[0-8])$/),
    condition: z.enum(['fragment', 'whole']),
    entryMode: z.enum(['self', 'verbatim']),
    attempts: z.array(z.string().regex(nameSyntax).nullable()).max(4),
    status: z.enum(['completed', 'skipped', 'interrupted']),
  })
  .strict()
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
