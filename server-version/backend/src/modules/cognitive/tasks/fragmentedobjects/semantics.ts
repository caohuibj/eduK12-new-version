import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { metricInfo } from './definitions'
export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: {
    schemaVersion: 1,
    key: 'fragmentedobjects/1.0.0/1.0.0',
    version: '1.0.0',
    clock: 'performance',
    randomizationAlgorithmVersion: 'fragmentedobjects-balanced-v1',
    trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }],
    measurementCriticalConfigPaths: ['*'],
  },
  qualityEffects: {
    noValid: 'invalid',
    incomplete: 'limited',
    interrupted: 'limited',
    missingBaseline: 'limited',
  },
  metricCategories: Object.fromEntries(Object.keys(metricInfo).map((k) => [k, 'perception'])),
  legacyStatus: 'DRAFT',
}
