import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { pvqRrCenteredScorer } from '../../../packages/pvq-rr-centered-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'pvq.rr.centered.v1', version: '1.0.0', scorer: pvqRrCenteredScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
