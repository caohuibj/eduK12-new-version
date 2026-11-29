import { z } from 'zod'
import { clockSchema, stationField, programConfig, time } from '../../device-performance/measurement'
import { material } from './protocol'
export const configSchema = programConfig(material)
export const trialSchema = z
  .object({
    station: stationField,
    block: z.number().int().min(0).max(2),
    period: z.number().int(),
    clock: clockSchema,
    status: z.enum(['complete', 'interrupted']),
    beats: z.array(time).max(8),
    taps: z.array(time).max(128),
    ended: time,
  })
  .strict()
export type RecordRow = z.infer<typeof trialSchema>
export type Config = z.infer<typeof configSchema>
