import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { metricInfo } from './definitions'
export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: {
    schemaVersion: 1,
    key: 'orthographicposition/1.0.0/1.0.0',
    version: '1.0.0',
    clock: 'performance',
    randomizationAlgorithmVersion: 'orthographicposition-balanced-v1',
    trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }],
    measurementCriticalConfigPaths: ['*'],
  },
  qualityEffects: { noValid: 'invalid', incomplete: 'limited', interrupted: 'limited' },
  metricCategories: Object.fromEntries(Object.keys(metricInfo).map((k) => [k, 'literacy'])),
  legacyStatus: 'DRAFT',
}
