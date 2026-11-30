import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const recognitionconfidenceEntry: CognitiveFrontendRegistryEntry = {
  testType: 'recognitionconfidence',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '再认判断的信心辨别',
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
    { key: 'type2Auc', label: '信心辨别面积', displayType: 'percentage' },
    { key: 'accuracy', label: '再认正确率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '再认判断的信心辨别',
    headlineMetric: 'type2Auc',
    summaryMetrics: ['type2Auc', 'accuracy'],
    showProductIndex: false,
    disclaimer:
      '词汇熟悉度、识字和一级再认表现影响机会数，尤其需防止全对时误读。显示下限用于试测，尚无分龄常模。',
  },
}
