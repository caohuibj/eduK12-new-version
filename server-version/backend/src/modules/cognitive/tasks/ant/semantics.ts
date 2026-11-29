import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { metricDefinitions, qualityDefinitions } from './definitions'

export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: {
    schemaVersion: 1, key: 'ant/2.0.0/2.0.0', version: '2.0.0', clock: 'performance',
    randomizationAlgorithmVersion: 'ant-fnv1a-mulberry32-v2', trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'],
  },
  qualityEffects: Object.fromEntries(Object.keys(qualityDefinitions).map(key => [key, key === 'noUsableTrials' ? 'invalid' : 'limited'])),
  metricCategories: Object.fromEntries(Object.keys(metricDefinitions).map(key => [key, 'attention_networks'])),
  legacyStatus: 'DRAFT',
}
