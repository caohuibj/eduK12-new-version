import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./CountingSpanTask').then(m => m.CountingSpanTask))
export const countingSpanEntry: CognitiveFrontendRegistryEntry = {
  testType: 'countingspan', engineVersion: '1.0.0', scoringVersion: '1.0.0', name: '儿童计数广度',
  RunnerComponent: runner, prepareRunner: runner.prepare, completionMode: 'task',
  readiness: { category: 'staged', inputs: ['keyboard', 'touch', 'pointer'], orientation: 'any', globalKeyboardCapture: true,
    resumeDisposition: 'restart-required', resumeReason: '组内已看过的图形及保持状态不能在刷新后重建。', frozenMediaSlots: ['instruction', 'example', 'stimulus'] },
  metricDefinitions: [{ key: 'recallPositionAccuracy', label: '按序回忆位置得分率', displayType: 'percentage' },
    { key: 'countingAccuracy', label: '点数正确率', displayType: 'percentage' },
    { key: 'ownCountRecallAccuracy', label: '本人所报数字的配对一致率', displayType: 'percentage' }],
  reportDefinition: { title: '儿童计数广度', headlineMetric: 'recallPositionAccuracy',
    summaryMetrics: ['recallPositionAccuracy', 'countingAccuracy'], showProductIndex: false,
    disclaimer: '结果仅描述本次点数及按序回忆，没有本地年龄常模。' },
}
