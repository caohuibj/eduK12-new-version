import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./MotTask').then((module) => module.MotTask))
export const registryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'mot',
  name: '多目标追踪',
  engineVersion: '2.0.0',
  scoringVersion: '2.0.0',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: true,
    resumeDisposition: 'restart-required',
    resumeReason: '连续的画面和已呈现的目标不能按题号恢复。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  completionMode: 'task',
  metricDefinitions: [
    { key: 'trackedRate', label: '追踪目标正确比例', displayType: 'percentage' },
    { key: 'load2Rate', label: '2目标选对比例', displayType: 'percentage' },
    { key: 'load3Rate', label: '3目标选对比例', displayType: 'percentage' },
    { key: 'load5Rate', label: '5目标选对比例', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '多目标追踪',
    headlineMetric: 'trackedRate',
    summaryMetrics: ['load2Rate', 'load3Rate', 'load5Rate'],
    showProductIndex: false,
    indexLabel: '本次记录',
    practicalTips: ['依次看每种目标数量的有效轮数和选对比例。'],
    disclaimer: '追踪数受校准、屏幕刷新、观看距离及选择方式影响。没有分龄常模，不据此推断最大追踪容量。',
  },
}
