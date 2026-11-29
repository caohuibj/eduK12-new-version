import { z } from 'zod'
import { material } from './protocol'
export const configSchema = z
  .object({
    totalTrials: z.literal(2),
    stimulusSetVersion: z.literal(material),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
export const trialSchema = z
  .object({
    storyId: z.enum(['A1', 'A2', 'B1', 'B2']),
    delivery: z.enum(['complete', 'interrupted']),
    finishedClips: z.array(z.string().max(8)).max(4),
    answers: z
      .array(z.object({ itemId: z.string().max(8), choice: z.enum(['A', 'B', 'C']).nullable() }).strict())
      .max(3),
  })
  .strict()
export type RecordRow = z.infer<typeof trialSchema>
export type Config = z.infer<typeof configSchema>
