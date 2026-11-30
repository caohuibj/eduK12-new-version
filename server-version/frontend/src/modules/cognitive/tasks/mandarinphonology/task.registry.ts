import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry, MetricDefinition } from '../../registry'
import { conditions, labels } from './protocol'
const Runner = deferredCognitiveRunner(() => import('./PhonologyTask').then((m) => m.PhonologyTask))
const metrics: MetricDefinition[] = [
  { key: 'validCount', label: '有效作答数', displayType: 'number' },
  { key: 'replayCount', label: '完整重听题数', displayType: 'number' },
  ...conditions.flatMap((c) => [
    { key: c + 'Accuracy', label: labels[c] + '辨别正确率', displayType: 'percentage' as const },
    { key: c + 'Correct', label: labels[c] + '选对数', displayType: 'number' as const },
    { key: c + 'Count', label: labels[c] + '有效题数', displayType: 'number' as const },
  ]),
]
export const mandarinPhonologyRunner: CognitiveFrontendRegistryEntry = {
  testType: 'mandarinphonology',
  name: '普通话音韵意识',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '已经听过的音节和重听次数未作为安全重挂断点持久化。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  metricDefinitions: metrics,
  reportDefinition: {
    title: '普通话音韵意识',
    headlineMetric: 'validCount',
    summaryMetrics: conditions.map((c) => c + 'Accuracy'),
    showProductIndex: false,
    disclaimer: '分别查看声母、韵母和声调的有效题数与正确率。',
  },
}
