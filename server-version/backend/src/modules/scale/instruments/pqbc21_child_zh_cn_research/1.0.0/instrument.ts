import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { pqbcChildScorer } from '../../../packages/pqbc-child-distress-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'pqbc.child.distress', version: '1.0.0', scorer: pqbcChildScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
