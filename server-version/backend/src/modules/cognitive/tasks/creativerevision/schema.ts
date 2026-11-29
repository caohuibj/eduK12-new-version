import { schoolConfig } from '../../school-performance/config'
export {
  workTrial as trialSchema,
  type WorkConfig as Config,
  type WorkRow as RecordRow,
} from '../../school-performance/work-scorer'
export const configSchema = schoolConfig('creativerevision')
