import { z } from 'zod'
import { matchesConfig, type Block, type Config } from './protocol'
export const configSchema = z.custom<Config>(
  (v) => !!v && typeof v === 'object' && matchesConfig(v as Record<string, unknown>),
)
const tick = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const trialSchema = z
  .object({
    phase: z.literal('test'),
    startUs: tick,
    endUs: tick,
    status: z.enum(['complete', 'interrupted']),
    stopReason: z
      .enum(['visibility_lost', 'window_blur', 'paint_stall', 'frame-log-bound', 'input-log-bound'])
      .nullable(),
    stages: z
      .array(
        z
          .object({ startUs: tick, endUs: tick.nullable(), framesUs: z.array(tick).min(1).max(120000) })
          .strict(),
      )
      .min(1)
      .max(302),
    events: z
      .array(
        z
          .object({
            atMs: z.number().finite().nonnegative(),
            slotIndex: z.number().int().min(0).max(301),
            opacity: z.number().min(0).max(1),
            type: z.enum(['down', 'up']),
            token: z
              .string()
              .max(25)
              .regex(/^(?:key:Space|focus:(?:Space|Enter|NumpadEnter)|pointer:-?\d{1,10})$/),
            input: z.enum(['touch', 'mouse', 'pen', 'keyboard']),
            repeat: z.boolean(),
            primary: z.boolean(),
          })
          .strict(),
      )
      .max(4096),
  })
  .strict()
  .refine(
    (b) => b.stages.reduce((n, s) => n + s.framesUs.length, 0) <= 120000,
    '画面记录超出上限',
  ) satisfies z.ZodType<Block>
