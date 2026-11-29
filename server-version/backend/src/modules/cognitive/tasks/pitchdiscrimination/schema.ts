import { z } from 'zod'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(12), z.literal(24), z.literal(36)]),
    stimulusSetVersion: z.literal('sine-pair-v1'),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
export const trialSchema = z
  .object({
    itemId: z.string().min(1).max(90),
    answerIndex: z.union([z.literal(0), z.literal(1)]).nullable(),
    playback: z.enum(['completed', 'interrupted', 'unavailable']),
    response: z.enum(['choice', 'unsure', 'inaudible', 'none']),
    interrupted: z.boolean(),
  })
  .strict()
  .refine(
    (t) =>
      t.playback === 'completed' && !t.interrupted
        ? t.response !== 'none' && (t.response === 'choice') === (t.answerIndex !== null)
        : t.answerIndex === null && t.response === 'none' && (t.playback !== 'interrupted' || t.interrupted),
    { message: 'Sound response must match the playback and interruption record' },
  )
export type SoundConfig = z.infer<typeof configSchema>
export type SoundRecord = z.infer<typeof trialSchema>
