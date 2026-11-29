import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./PostErrorTask').then((m) => m.PostErrorTask))
export const posterroradjustmentEntry: CognitiveFrontendRegistryEntry = {
  testType: 'posterroradjustment',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '错误后的行为调整',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: true,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新会中断方向作答和连续观察。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    {
      key: 'rtDifferenceMs',
      label: '错后反应时差',
      displayType: 'ms',
    },
    {
      key: 'accuracyDifference',
      label: '错后正确率差',
      displayType: 'percentage',
    },
  ],
  reportDefinition: {
    title: '错误后的行为调整',
    headlineMetric: 'rtDifferenceMs',
    summaryMetrics: ['rtDifferenceMs', 'accuracyDifference'],
    showProductIndex: false,
    disclaimer:
      '错后改变可能受错误的稀少性、惊异和速度准确权衡影响。四对是试测报告显示下限。尚无分龄常模或重测信度证据。',
  },
}
