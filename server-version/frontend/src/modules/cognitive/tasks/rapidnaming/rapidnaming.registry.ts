import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const rapidnamingEntry: CognitiveFrontendRegistryEntry = {
  testType: 'rapidnaming',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '快速连续命名',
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
    { key: 'elapsedMs', label: '有效页总命名时间', displayType: 'number' },
    { key: 'correctlyNamedPerSecond', label: '每秒最终正确命名', displayType: 'number' },
    { key: 'errors', label: '命名错误', displayType: 'number' },
  ],
  reportDefinition: {
    title: '快速连续命名',
    headlineMetric: 'elapsedMs',
    summaryMetrics: ['elapsedMs', 'correctlyNamedPerSecond', 'errors'],
    showProductIndex: false,
    disclaimer:
      '操作采用主试计时，保留每格核对结果。口语熟悉度、构音、视觉扫描与按键反应影响结果。没有录制学生声音，需实测计时和观察者一致性。',
  },
}
