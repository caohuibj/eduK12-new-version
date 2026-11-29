import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const smelltasteidEntry: CognitiveFrontendRegistryEntry = {
  testType: 'smelltasteid',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '实体气味与味质辨识',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '中途刷新可能丢失尚未核对完的现场观察，请主试重新安排。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'odorAccuracy', label: '气味辨认正确率', displayType: 'percentage' },
    { key: 'tasteAccuracy', label: '味质辨认正确率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '实体气味与味质辨识',
    headlineMetric: 'odorAccuracy',
    summaryMetrics: ['odorAccuracy', 'tasteAccuracy'],
    showProductIndex: false,
    disclaimer: '鼻塞、口腔状态、近期饮食、熟悉度和材料老化均可改变表现。',
  },
}
