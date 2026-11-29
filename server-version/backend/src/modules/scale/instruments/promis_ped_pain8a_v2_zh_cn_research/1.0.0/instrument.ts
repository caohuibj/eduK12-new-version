import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { promisPediatricPain8aScorer } from '../../../packages/promis-pediatric-pain8a-v2-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'promis.pediatric.pain8a.v2', version: '1.0.0', scorer: promisPediatricPain8aScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
