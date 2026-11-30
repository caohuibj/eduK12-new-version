import type { ScaleInstrumentSourceV1 } from '../../../onboarding/types'
import { uricaReadinessScorer } from '../../../packages/urica-psychotherapy-readiness-scorer'
import source from './source.json'

export const SCALE_INSTRUMENT_SOURCE = {
  ...source,
  executable: {
    ...source.executable,
    scorerPlugins: [{ key: 'urica.psychotherapy.readiness', version: '1.0.0', scorer: uricaReadinessScorer }],
  },
} as unknown as ScaleInstrumentSourceV1
