import { configFor } from '../../block-activities/scoring'
import { material } from './protocol'
export { trialSchema, type Config, type RecordRow } from '../../block-activities/scoring'
export const configSchema = configFor(material)
