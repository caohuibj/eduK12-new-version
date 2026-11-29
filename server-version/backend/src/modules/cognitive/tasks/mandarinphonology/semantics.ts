import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { metricInfo } from './metric-info'
export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: {
    schemaVersion: 1,
    key: 'mandarinphonology/1.0.0/1.0.0',
    version: '1.0.0',
    clock: 'performance',
    randomizationAlgorithmVersion: 'mandarin-oddity-block9-v1',
    trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }],
    measurementCriticalConfigPaths: ['*'],
  },
  qualityEffects: { noValid: 'invalid', incomplete: 'limited', interrupted: 'limited', unclear: 'limited' },
  metricCategories: Object.fromEntries(Object.keys(metricInfo).map((key) => [key, 'language'])),
  legacyStatus: 'DRAFT',
}
