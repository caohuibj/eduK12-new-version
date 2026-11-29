import { z } from 'zod'
import { schoolConfig } from '../../school-performance/config'
export const configSchema = schoolConfig('rapidnaming')
export const trialSchema = z
  .object({
    item: z.number().int().min(1).max(3),
    icons: z.array(z.string().max(15)).length(30),
    elapsedMs: z.number().int().min(0).max(3600000),
    status: z.enum(['observed', 'interrupted']),
    marks: z.array(z.enum(['correct', 'corrected', 'error', 'omitted', 'uncertain'])).max(30),
  })
  .strict()
export type Config = z.infer<typeof configSchema>
export type RecordRow = z.infer<typeof trialSchema>
