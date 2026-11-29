import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const dynamicworldEntry: CognitiveFrontendRegistryEntry = {
  testType: 'dynamicworld',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '动态微世界问题解决',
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
    { key: 'relationAccuracy', label: '关系识别正确率', displayType: 'percentage' },
    { key: 'goalRate', label: '目标达成率', displayType: 'percentage' },
    { key: 'meanDistance', label: '终点距目标的平均格数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '动态微世界问题解决',
    headlineMetric: 'relationAccuracy',
    summaryMetrics: ['relationAccuracy', 'goalRate', 'meanDistance'],
    showProductIndex: false,
    disclaimer:
      '供理解规则的初高中学生试测，阅读理解、工作记忆和探索习惯会影响表现。较少系统不足以评定一般问题解决能力。',
  },
}
