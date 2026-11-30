import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { metricInfo } from './definitions'
export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: {
    schemaVersion: 1,
    key: 'repetitionpriming/1.0.0/1.0.0',
    version: '1.0.0',
    clock: 'performance',
    randomizationAlgorithmVersion: 'rp-matched-list-v1',
    trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }],
    measurementCriticalConfigPaths: ['*'],
  },
  qualityEffects: {
    noPairs: 'invalid',
    incomplete: 'limited',
    exposureLoss: 'limited',
    interrupted: 'limited',
  },
  metricCategories: Object.fromEntries(Object.keys(metricInfo).map((k) => [k, 'learning'])),
  legacyStatus: 'DRAFT',
}
