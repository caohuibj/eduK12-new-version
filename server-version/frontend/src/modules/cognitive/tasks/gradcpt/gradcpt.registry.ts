import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./GradTask').then((module) => module.GradTask))
export const registryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'gradcpt',
  name: '渐变持续操作',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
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
    { key: 'omissionRate', label: '城市漏按比例', displayType: 'percentage' },
    { key: 'falseAlarmRate', label: '山景误按比例', displayType: 'percentage' },
    { key: 'medianRtMs', label: '正确反应中位用时', displayType: 'number' },
    { key: 'rtSdMs', label: '正确反应用时标准差', displayType: 'number' },
  ],
  reportDefinition: {
    title: '渐变持续操作',
    headlineMetric: 'omissionRate',
    summaryMetrics: ['falseAlarmRate', 'medianRtMs', 'rtSdMs'],
    showProductIndex: false,
    indexLabel: '本次记录',
    practicalTips: ['先分别看城市和山景各有几次机会，再看正确城市反应的用时与波动。'],
    disclaimer:
      '体验版有10次山景机会，每次占10个百分点；研究版有32次，每次占3.125个百分点。设备、视力和疲劳会影响本次表现；没有同龄常模或临床界值。',
  },
}
