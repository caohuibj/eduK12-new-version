import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./ErrorAwarenessTask').then((m) => m.ErrorAwarenessTask))
export const errorawarenessEntry: CognitiveFrontendRegistryEntry = {
  testType: 'errorawareness',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '反馈前错误觉察',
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
      key: 'detectionRate',
      label: '实际错误的觉察率',
      displayType: 'percentage',
    },
    {
      key: 'falseAlarmRate',
      label: '正确选择的误报率',
      displayType: 'percentage',
    },
  ],
  reportDefinition: {
    title: '反馈前错误觉察',
    headlineMetric: 'detectionRate',
    summaryMetrics: ['detectionRate', 'falseAlarmRate'],
    showProductIndex: false,
    disclaimer:
      '错误发生率、对按键的熟悉程度及倾向报告错误的程度影响结果。试测显示下限为每类4次机会，尚待儿童分龄试测及信度研究。',
  },
}
