import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { asqOutpatientScorer } from '../../../packages/asq-youth-outpatient-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'asq.youth.outpatient', version: '1.0.0', scorer: asqOutpatientScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
