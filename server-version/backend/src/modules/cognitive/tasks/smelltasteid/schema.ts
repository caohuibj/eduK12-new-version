import { schoolConfig } from '../../school-performance/config'
import { observationSchema } from '../../field-observation/record'
export type { Config, Observation as RecordRow } from '../../field-observation/record'
export const configSchema = schoolConfig('smelltasteid')
export const trialSchema = observationSchema
