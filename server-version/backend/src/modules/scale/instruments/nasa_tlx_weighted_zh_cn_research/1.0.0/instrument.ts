import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { nasaTlxWeightedScorer } from '../../../packages/nasa-tlx-weighted-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'nasa.tlx.weighted.v1', version: '1.0.0', scorer: nasaTlxWeightedScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
