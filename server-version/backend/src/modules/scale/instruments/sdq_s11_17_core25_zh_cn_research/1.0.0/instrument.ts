import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { sdqSelfCore25Scorer } from '../../../packages/sdq-self-core25-prorating-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'sdq.self.core25.prorating', version: '1.0.0', scorer: sdqSelfCore25Scorer }],
  },
} as unknown as ScaleInstrumentSourceV1
