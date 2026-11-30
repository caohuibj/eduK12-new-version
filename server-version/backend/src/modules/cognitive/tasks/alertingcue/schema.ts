import { z } from 'zod'
import { stimulusVersion, timing, windowMs, type Item } from './protocol'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(24), z.literal(48), z.literal(96)]),
    stimulusSetVersion: z.literal(stimulusVersion),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
const ms = z.number().finite().nonnegative()
export const trialSchema = z
  .object({
    warning: z.boolean(),
    direction: z.enum(['left', 'right']),
    fixMs: z.union([z.literal(350), z.literal(600), z.literal(850)]),
    gapMs: z.union([z.literal(300), z.literal(550)]),
    cueOnMs: ms,
    cueOffMs: ms,
    targetOnMs: ms,
    targetOffMs: ms,
    choice: z.union([z.literal(0), z.literal(1)]).nullable(),
    input: z.enum(['keyboard', 'pointer', 'touch']).nullable(),
    rtMs: ms.lt(windowMs).nullable(),
    premature: z.boolean(),
    interrupted: z.boolean(),
  })
  .strict()
  .refine(
    (r) =>
      r.cueOnMs <= r.cueOffMs &&
      r.cueOffMs <= r.targetOnMs &&
      r.targetOnMs <= r.targetOffMs &&
      (r.choice === null) === (r.rtMs === null) &&
      (r.choice === null) === (r.input === null) &&
      (r.rtMs === null || r.rtMs <= r.targetOffMs - r.targetOnMs + 0.001),
    'Invalid phase clock or response',
  )
export type Config = z.infer<typeof configSchema>
export type RecordRow = z.infer<typeof trialSchema>
export function timingUsable(item: Item, row: RecordRow) {
  const t = timing(item, false)
  // A callback can land a frame early relative to the event loop deadline; a long stall invalidates this timed item.
  const matches = (actual: number, expected: number) => actual >= expected - 20 && actual <= expected + 100
  return (
    matches(row.cueOnMs, t.fixMs) &&
    matches(row.cueOffMs - row.cueOnMs, t.cueMs) &&
    matches(row.targetOnMs - row.cueOffMs, t.gapMs) &&
    matches(row.targetOffMs - row.targetOnMs, row.rtMs ?? t.windowMs)
  )
}
