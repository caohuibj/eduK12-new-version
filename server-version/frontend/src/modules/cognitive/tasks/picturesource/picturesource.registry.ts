import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const picturesourceEntry: CognitiveFrontendRegistryEntry = {
  testType: 'picturesource',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '图片来源记忆',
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
    { key: 'sourceAccuracy', label: '已认出旧图的来源正确率', displayType: 'percentage' },
    { key: 'hitRate', label: '旧图命中率', displayType: 'percentage' },
    { key: 'falseAlarmRate', label: '新图误认率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '图片来源记忆',
    headlineMetric: 'sourceAccuracy',
    summaryMetrics: ['sourceAccuracy', 'hitRate', 'falseAlarmRate'],
    showProductIndex: false,
    disclaimer:
      '熟悉度、先做过相同图库的其他任务和正确认出旧图的数量会影响结果。适用于能看清线图并理解册名的学生。',
  },
}
