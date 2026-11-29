import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const gratingorientationEntry: CognitiveFrontendRegistryEntry = {
  testType: 'gratingorientation',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '指腹光栅方向辨别',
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
    { key: 'thinAccuracy', label: '0.75 mm 正确率', displayType: 'percentage' },
    { key: 'middleAccuracy', label: '1.25 mm 正确率', displayType: 'percentage' },
    { key: 'wideAccuracy', label: '2.00 mm 正确率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '指腹光栅方向辨别',
    headlineMetric: 'thinAccuracy',
    summaryMetrics: ['thinAccuracy', 'middleAccuracy', 'wideAccuracy'],
    showProductIndex: false,
    disclaimer: '三档离散宽度只能夹定辨别阈值。皮肤状况、接触力和猜测会影响结果。',
  },
}
