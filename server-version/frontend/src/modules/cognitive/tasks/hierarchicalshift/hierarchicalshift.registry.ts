import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() =>
  import('./HierarchicalShiftTask').then((module) => module.HierarchicalShiftTask),
)
export const hierarchicalShiftEntry: CognitiveFrontendRegistryEntry = {
  testType: 'hierarchicalshift',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '整体与局部目标交替搜索',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'timed-response',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: true,
    resumeDisposition: 'restart-required',
    resumeReason: '正式刺激、反应与同一页面的帧时间绑定，中途离开后须重新施测。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'toGlobalCostMs', label: '转向整体的耗时差', displayType: 'ms' },
    { key: 'toLocalCostMs', label: '转向局部的耗时差', displayType: 'ms' },
  ],
  reportDefinition: {
    title: '整体与局部目标交替搜索',
    headlineMetric: 'toGlobalCostMs',
    summaryMetrics: ['toGlobalCostMs', 'toLocalCostMs'],
    showProductIndex: false,
    disclaimer: '结果描述本次整体与局部层级之间的注意转换。',
  },
}
