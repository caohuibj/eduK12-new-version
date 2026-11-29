import { z } from 'zod'
import { matchesConfig, type Config, type Trial } from './protocol'
const time = z.number().finite().nonnegative(),
  calibration = z
    .object({
      referenceCssPx: z.number().min(50).max(430),
      viewingDistanceMm: z.number().min(100).max(2000),
      viewportWidth: time.positive(),
      viewportHeight: time.positive(),
      devicePixelRatio: time.positive(),
      zoom: time.positive(),
    })
    .strict()
export const configSchema = z.custom<Config>(
  (v) => !!v && typeof v === 'object' && matchesConfig(v as Record<string, unknown>),
)
export const trialSchema = z
  .object({
    phase: z.literal('test'),
    index: z.number().int().nonnegative(),
    load: z.union([z.literal(2), z.literal(3), z.literal(5)]),
    calibration,
    cueOn: time,
    motionOn: time.nullable(),
    hideOn: time.nullable(),
    probeOn: time.nullable(),
    end: time,
    frameOffsetsMs: z.array(time).max(4096),
    frameDeltasUs: z.array(z.number().int().min(0).max(8050000)).min(1000).max(4096).optional(),
    selected: z.array(z.number().int().min(0).max(9)).max(5),
    stop: z.enum(['complete', 'visibility_lost', 'window_blur', 'layout_changed', 'frame_capacity']),
  })
  .strict()
  .refine(
    (t) => !t.frameDeltasUs || t.frameOffsetsMs.length === 0,
    '只允许一种帧编码',
  ) satisfies z.ZodType<Trial>
