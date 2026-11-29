import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const selectiverestudyEntry: CognitiveFrontendRegistryEntry = {
  testType: 'selectiverestudy',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '限时自选重学',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新会中断本区组的材料和作答顺序。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'gainDifference', label: '两种安排的收益差', displayType: 'percentage' },
    { key: 'weakPicks', label: '重学初次未答对的项目次数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '限时自选重学',
    headlineMetric: 'gainDifference',
    summaryMetrics: ['gainDifference', 'weakPicks'],
    showProductIndex: false,
    disclaimer: '材料难度、输入与内容熟悉度可能影响差值。小样本内的收益差不能单独归因于学习策略。',
  },
}
