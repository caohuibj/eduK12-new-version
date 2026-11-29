import { z } from 'zod'
import { windowMs } from './protocol'
export const configSchema = z
  .object({
    totalTrials: z.union([z.literal(17), z.literal(34), z.literal(51)]),
    report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
  })
  .strict()
const clock = z.number().finite().nonnegative()
export const trialSchema = z
  .object({
    itemId: z.string().min(1).max(40),
    cueOnMs: clock,
    cueOffMs: clock,
    targetOnMs: clock,
    targetOffMs: clock,
    choice: z.union([z.literal(0), z.literal(1)]).nullable(),
    input: z.enum(['keyboard', 'pointer', 'touch']).nullable(),
    rtMs: clock.nullable(),
    premature: z.boolean(),
    interrupted: z.boolean(),
  })
  .strict()
  .refine(
    (r) =>
      r.cueOffMs >= r.cueOnMs &&
      r.targetOnMs >= r.cueOffMs &&
      r.targetOffMs >= r.targetOnMs &&
      (r.choice !== null) === (r.input !== null) &&
      (r.choice !== null) === (r.rtMs !== null) &&
      (r.rtMs === null || (r.rtMs < windowMs && r.rtMs <= r.targetOffMs - r.targetOnMs + 2)),
    '呈现或反应时间不符合协议',
  )
export type Config = z.infer<typeof configSchema>
export type Trial = z.infer<typeof trialSchema>
