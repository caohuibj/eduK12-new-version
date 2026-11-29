import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry, MetricDefinition } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./ConfidenceTask').then(m => m.ConfidenceTask))
const metrics: MetricDefinition[] = [
  { key: 'pairedCount', label: '完整配对数', displayType: 'number' },
  { key: 'judgedCount', label: '已判断题数', displayType: 'number' },
  { key: 'judgmentAccuracy', label: '左右判断正确率', displayType: 'percentage' },
  ...[1, 2, 3, 4].flatMap(level => [
    { key: 'confidence' + level + 'Count', label: level + '档配对数', displayType: 'number' as const },
    { key: 'confidence' + level + 'Correct', label: level + '档选对数', displayType: 'number' as const },
    { key: 'confidence' + level + 'Accuracy', label: level + '档判断正确率', displayType: 'percentage' as const },
  ]),
]
export const confidenceRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'perceptual-confidence', name: '知觉判断与信心', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  readiness: { category: 'decision', inputs: ['keyboard', 'pointer', 'touch'], orientation: 'any', globalKeyboardCapture: true,
    resumeDisposition: 'restart-required', resumeReason: '图案呈现和判断后信心的中间状态仅存在本次页面中。', frozenMediaSlots: ['instruction', 'example', 'stimulus'] },
  completionMode: 'task', RunnerComponent: Runner, prepareRunner: Runner.prepare, metricDefinitions: metrics,
  reportDefinition: { title: '知觉判断与信心', headlineMetric: 'pairedCount', summaryMetrics: metrics.slice(1).map(m => m.key), showProductIndex: false,
    disclaimer: '信心档次只表示本次把握的顺序。先看每档有几题，再看该档正确率。' },
}
