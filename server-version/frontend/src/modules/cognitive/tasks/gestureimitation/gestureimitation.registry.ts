import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const gestureimitationEntry: CognitiveFrontendRegistryEntry = {
  testType: 'gestureimitation',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '有意义与无意义手势模仿',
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
    { key: 'meaningfulAccuracy', label: '有意义手势一致判定正确率', displayType: 'percentage' },
    { key: 'novelAccuracy', label: '无意义手势一致判定正确率', displayType: 'percentage' },
    { key: 'agreement', label: '两位观察者一致率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '有意义与无意义手势模仿',
    headlineMetric: 'meaningfulAccuracy',
    summaryMetrics: ['meaningfulAccuracy', 'novelAccuracy', 'agreement'],
    showProductIndex: false,
    disclaimer: '陌生手势的意义依文化而变，身体活动范围及示范一致性会影响评分。',
  },
}
