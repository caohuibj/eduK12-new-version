import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { cats2DimensionalScorer } from '../../../packages/cats2-dimensional-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'cats2.self.dimensional', version: '1.0.0', scorer: cats2DimensionalScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
