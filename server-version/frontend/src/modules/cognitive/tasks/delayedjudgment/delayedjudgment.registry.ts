import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const delayedjudgmentEntry: CognitiveFrontendRegistryEntry = {
  testType: 'delayedjudgment',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '延迟学习判断',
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
    { key: 'predictionAuc', label: '学习预测区分面积', displayType: 'percentage' },
    { key: 'recallRate', label: '实际线索回忆率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '延迟学习判断',
    headlineMetric: 'predictionAuc',
    summaryMetrics: ['predictionAuc', 'recallRate'],
    showProductIndex: false,
    disclaimer: '识字、中文输入、配对难度与延迟长度都会影响表现。结果描述本次预测的区分度，尚待儿童试测。',
  },
}
