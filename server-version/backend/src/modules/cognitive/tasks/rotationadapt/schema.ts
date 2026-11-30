import { z } from 'zod'
import { stationField, programConfig, time } from '../../device-performance/measurement'
import { material } from './protocol'
export const configSchema = programConfig(material)
const point = z.tuple([time, z.number().finite().min(-3).max(3), z.number().finite().min(-3).max(3)])
export const trialSchema = z
  .object({
    station: stationField,
    block: z.number().int().min(0).max(2),
    status: z.enum(['complete', 'interrupted']),
    pointer: z.enum(['mouse', 'pen']),
    radiusPx: z.number().finite().min(40).max(600),
    handHidden: z.literal(true),
    moves: z
      .array(
        z.object({ angle: z.number(), rotation: z.number(), points: z.array(point).min(1).max(100) }).strict(),
      )
      .max(20),
  })
  .strict()
export type RecordRow = z.infer<typeof trialSchema>
export type Config = z.infer<typeof configSchema>
