import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./FactRecallTask').then((m) => m.FactRecallTask))
export const runner: CognitiveFrontendRegistryEntry = {
  testType: 'factrecall',
  name: '一般事实线索回忆',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '刺激已经呈现，重挂会改变题目熟悉度与时间。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  metricDefinitions: [
    {
      key: 'scheduledCount',
      label: '安排题数',
      displayType: 'number',
    },
    {
      key: 'validCount',
      label: '有效题数',
      displayType: 'number',
    },
    {
      key: 'answeredCount',
      label: '输入作答数',
      displayType: 'number',
    },
    {
      key: 'correctCount',
      label: '可接受答案命中数',
      displayType: 'number',
    },
    {
      key: 'unmatchedCount',
      label: '输入未匹配数',
      displayType: 'number',
    },
    {
      key: 'unansweredCount',
      label: '主动未答数',
      displayType: 'number',
    },
    {
      key: 'interruptedCount',
      label: '中断题数',
      displayType: 'number',
    },
    {
      key: 'recallAccuracy',
      label: '有效题提取正确率',
      displayType: 'percentage',
    },
    {
      key: 'answeredAccuracy',
      label: '已答题匹配率',
      displayType: 'percentage',
    },
    {
      key: 'medianRecallMs',
      label: '正确提取标记时间中位数',
      displayType: 'ms',
    },
    {
      key: 'medianEntryMs',
      label: '文字输入时间中位数',
      displayType: 'ms',
    },
  ],
  reportDefinition: {
    title: '一般事实线索回忆',
    headlineMetric: 'validCount',
    summaryMetrics: ['recallAccuracy', 'medianRecallMs'],
    showProductIndex: false,
    disclaimer:
      '每档各有12个正式问题，四类内容均衡抽取。本次比例反映题库和个人接触经验。记起时间还包含读题、决定与点击；打字时间另列。文化或课程机会不同会改变结果。',
  },
}
