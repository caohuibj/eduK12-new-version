import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { pidChildScorer } from '../../../packages/pid5bf-child-prorating-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'pid5bf.child.prorating', version: '1.0.0', scorer: pidChildScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
