import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { metricDefinitions, qualityDefinitions } from './definitions'
export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: { schemaVersion: 1, key: 'countingspan/1.0.0/1.0.0', version: '1.0.0', clock: 'performance',
    randomizationAlgorithmVersion: 'countingspan-fnv1a-lcg-v1', trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
  qualityEffects: Object.fromEntries(Object.keys(qualityDefinitions).map(key => [key, key === 'noUsableData' ? 'invalid' : 'limited'])),
  metricCategories: Object.fromEntries(Object.keys(metricDefinitions).map(key => [key, 'complex_span'])), legacyStatus: 'DRAFT',
}
