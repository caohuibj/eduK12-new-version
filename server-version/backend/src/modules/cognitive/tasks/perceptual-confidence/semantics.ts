import type { CognitiveExecutionSemanticsV1 } from '../../task-package.types'
import { scheduleVersion } from './protocol'
import { metricInfo } from './metric-info'

export const executionSemantics: CognitiveExecutionSemanticsV1 = {
  protocol: { schemaVersion: 1, key: 'perceptual-confidence/1.0.0/1.0.0', version: '1.0.0', clock: 'performance',
    randomizationAlgorithmVersion: scheduleVersion, trialEnvelopeVersion: 1,
    phases: [{ key: 'test', persists: true, required: true }], measurementCriticalConfigPaths: ['*'] },
  qualityEffects: { noJudgments: 'invalid', timingDeviation: 'limited', noPairs: 'limited', incompletePairs: 'limited', interrupted: 'limited' },
  metricCategories: Object.fromEntries(Object.keys(metricInfo).map(key => [key, 'metacognition'])),
  legacyStatus: 'DRAFT',
}
