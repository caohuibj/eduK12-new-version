import { configuration } from '../../error-monitoring/schema'
export {
  awarenessSchema as trialSchema,
  type Config,
  type AwarenessObservation as RecordRow,
} from '../../error-monitoring/schema'
export const configSchema = configuration('errorawareness')
