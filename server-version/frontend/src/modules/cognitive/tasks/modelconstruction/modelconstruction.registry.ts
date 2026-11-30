import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const modelconstructionEntry: CognitiveFrontendRegistryEntry = {
  testType: 'modelconstruction',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '按模型进行空间构造',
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
    { key: 'positionRate', label: '目标格层高匹配率', displayType: 'percentage' },
    { key: 'relationRate', label: '相邻连接重合率', displayType: 'percentage' },
    { key: 'exactModels', label: '完全一致模型数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '按模型进行空间构造',
    headlineMetric: 'positionRate',
    summaryMetrics: ['positionRate', 'relationRate', 'exactModels'],
    showProductIndex: false,
    disclaimer: '比较受视角、构件尺寸和手部操作影响。只解释这些原创模型上的表现。',
  },
}
