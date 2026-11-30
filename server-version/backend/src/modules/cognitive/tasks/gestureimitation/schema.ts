import { schoolConfig } from '../../school-performance/config'
import { observationSchema } from '../../field-observation/record'
export type { Config, Observation as RecordRow } from '../../field-observation/record'
export const configSchema = schoolConfig('gestureimitation')
export const trialSchema = observationSchema
