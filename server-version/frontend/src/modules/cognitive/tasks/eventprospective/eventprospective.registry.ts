import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() =>
  import('./EventProspectiveTask').then((m) => m.EventProspectiveTask),
)
export const eventProspectiveEntry: CognitiveFrontendRegistryEntry = {
  testType: 'eventprospective',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '事件线索前瞻记忆',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: true,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新后无法重建已经学过的约定、间隔和线索暴露。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'hitRate', label: '意图命中率', displayType: 'percentage' },
    { key: 'falseAlarmRate', label: '非目标误按率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '事件线索前瞻记忆',
    headlineMetric: 'hitRate',
    summaryMetrics: ['hitRate', 'falseAlarmRate'],
    showProductIndex: false,
    disclaimer: '结果仅描述本次遇到约定线索时执行意图的表现，没有本地年龄常模。',
  },
}
