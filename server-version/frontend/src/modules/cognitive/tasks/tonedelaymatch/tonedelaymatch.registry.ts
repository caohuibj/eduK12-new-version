import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./ToneDelayMatchTask').then((m) => m.ToneDelayMatchTask))
export const tonedelaymatchEntry: CognitiveFrontendRegistryEntry = {
  testType: 'tonedelaymatch',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '非言语声音延迟匹配',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新后无法重建题内听音暴露。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    {
      key: 'baselineAccuracy',
      label: '短间隔辨听正确率',
      displayType: 'percentage',
    },
    {
      key: 'shortDelayHitRate',
      label: '1.5秒命中率',
      displayType: 'percentage',
    },
    {
      key: 'shortDelayFalseAlarmRate',
      label: '1.5秒虚报率',
      displayType: 'percentage',
    },
    {
      key: 'longDelayHitRate',
      label: '4秒命中率',
      displayType: 'percentage',
    },
    {
      key: 'longDelayFalseAlarmRate',
      label: '4秒虚报率',
      displayType: 'percentage',
    },
  ],
  reportDefinition: {
    title: '非言语声音延迟匹配',
    headlineMetric: 'baselineAccuracy',
    summaryMetrics: [
      'baselineAccuracy',
      'shortDelayHitRate',
      'shortDelayFalseAlarmRate',
      'longDelayHitRate',
      'longDelayFalseAlarmRate',
    ],
    showProductIndex: false,
    disclaimer: '本次是单个音高的短时匹配。未测多项目容量，没有年龄常模或诊断界值。',
  },
}
