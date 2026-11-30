import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { crafft21Scorer } from '../../../packages/crafft-v21-branches-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'crafft.v21.branches', version: '1.0.0', scorer: crafft21Scorer }],
  },
} as unknown as ScaleInstrumentSourceV1
