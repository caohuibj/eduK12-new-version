import { z } from 'zod'
import { stationField, programConfig, time, clockSchema } from '../../device-performance/measurement'
import { material } from './protocol'
export const configSchema = programConfig(material)
const pulse = z.object({ on: time, off: time }).strict()
export const trialSchema = z
  .object({
    station: stationField,
    block: z.number().int().min(0).max(2),
    status: z.enum(['complete', 'interrupted']),
    clock: clockSchema,
    events: z
      .array(
        z
          .object({
            flashes: z.number().int().min(0).max(2),
            beeps: z.number().int().min(0).max(2),
            scheduled: time,
            audio: z.array(time).max(2),
            visual: z.array(pulse).max(2),
            answer: z.union([z.literal(0), z.literal(1), z.literal(2), z.null()]),
            responded: time.nullable(),
          })
          .strict(),
      )
      .max(16),
  })
  .strict()
export type RecordRow = z.infer<typeof trialSchema>
export type Config = z.infer<typeof configSchema>
