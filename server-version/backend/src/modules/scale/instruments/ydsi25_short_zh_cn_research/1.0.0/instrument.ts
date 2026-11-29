import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { ydsiShortScorer } from '../../../packages/ydsi-short-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'ydsi.short.v1', version: '1.0.0', scorer: ydsiShortScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
