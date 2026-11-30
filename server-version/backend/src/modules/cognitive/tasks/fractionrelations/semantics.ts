import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { metricDefinitions, qualityDefinitions } from './definitions'

export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: { schemaVersion: 1, key: 'fractionrelations/1.0.0/1.0.0', version: '1.0.0', clock: 'performance',
    randomizationAlgorithmVersion: 'fractionrelations-balanced-v1', trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
  qualityEffects: Object.fromEntries(Object.keys(qualityDefinitions).map(key => [key, key === 'noUsableResponses' ? 'invalid' : 'limited'])),
  metricCategories: Object.fromEntries(Object.keys(metricDefinitions).map(key => [key, 'fraction_relations'])), legacyStatus: 'DRAFT',
}
