import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./CausalControlsTask').then((m) => m.CausalControlsTask))
export const runner: CognitiveFrontendRegistryEntry = {
  testType: 'causalcontrols',
  name: '控制变量与因果证据判断',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '读过的故事和已作答的各阶段不能在新页面重复呈现。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  metricDefinitions: [
    {
      key: 'scheduledCount',
      label: '安排情境数',
      displayType: 'number',
    },
    {
      key: 'interruptedCount',
      label: '中断情境数',
      displayType: 'number',
    },
    {
      key: 'skippedCount',
      label: '跳过问题数',
      displayType: 'number',
    },
    {
      key: 'comparisonCount',
      label: '对照判断有效数',
      displayType: 'number',
    },
    {
      key: 'comparisonCorrect',
      label: '有效对照选对数',
      displayType: 'number',
    },
    {
      key: 'comparisonAccuracy',
      label: '有效对照选择正确率',
      displayType: 'percentage',
    },
    {
      key: 'conclusionCount',
      label: '结论判断有效数',
      displayType: 'number',
    },
    {
      key: 'conclusionCorrect',
      label: '证据结论选对数',
      displayType: 'number',
    },
    {
      key: 'conclusionAccuracy',
      label: '证据结论正确率',
      displayType: 'percentage',
    },
  ],
  reportDefinition: {
    title: '控制变量与因果证据判断',
    headlineMetric: 'comparisonCount',
    summaryMetrics: ['comparisonAccuracy', 'conclusionAccuracy'],
    showProductIndex: false,
    disclaimer: '分别看选择对照和解释证据的表现。结果受实验经验与阅读理解影响，尚无本地年龄常模。',
  },
}
