import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { esqCorcPlusScorer } from '../../../packages/esq-corcplus-missing-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'esq.parent.corcplus', version: '1.0.0', scorer: esqCorcPlusScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
