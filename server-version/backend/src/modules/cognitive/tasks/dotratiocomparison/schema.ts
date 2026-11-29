import { z } from 'zod'
import { bankVersion, fixationMs, durationMs, responseWindowMs } from './protocol'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(24), z.literal(48), z.literal(72)]),
    bankVersion: z.literal(bankVersion),
    presentationMs: z.literal(durationMs),
    fixationMs: z.literal(fixationMs),
    responseWindowMs: z.literal(responseWindowMs),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
const time = z.number().finite().nonnegative()
export const trialSchema = z
  .object({
    itemId: z.string().min(1).max(80),
    fixationAtMs: time,
    presentedAtMs: time.nullable(),
    hiddenAtMs: time.nullable(),
    endAtMs: time,
    maxFrameGapMs: time,
    frameCount: z.number().int().nonnegative(),
    response: z.enum(['left', 'right']).nullable(),
    input: z.enum(['keyboard', 'touch', 'pointer']).nullable(),
    interrupted: z.boolean(),
    premature: z.boolean(),
  })
  .strict()
  .refine((r) => {
    if (r.endAtMs < r.fixationAtMs || (r.response === null) !== (r.input === null)) return false
    if (r.presentedAtMs === null)
      return r.interrupted && r.hiddenAtMs === null && r.response === null && r.frameCount === 0
    if (r.presentedAtMs < r.fixationAtMs || r.presentedAtMs > r.endAtMs) return false
    if (r.hiddenAtMs === null) return r.interrupted && r.response === null
    if (r.hiddenAtMs < r.presentedAtMs || r.hiddenAtMs > r.endAtMs) return false
    if (r.interrupted) return r.response === null
    return r.response === null
      ? r.endAtMs - r.hiddenAtMs >= responseWindowMs
      : r.endAtMs - r.hiddenAtMs < responseWindowMs
  }, 'Invalid display/response timeline')
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
