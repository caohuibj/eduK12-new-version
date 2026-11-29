import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const soundflashEntry: CognitiveFrontendRegistryEntry = {
  testType: 'soundflash',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '声诱发闪光整合',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['pointer', 'touch', 'keyboard'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'trial-boundary-safe',
    resumeReason: '完整记录在当前浏览器保存，可从已保存的正式记录边界继续。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'fissionDifference', label: '一闪误报两次的条件差', displayType: 'number' },
    { key: 'fusionDifference', label: '两闪误报一次的条件差', displayType: 'number' },
  ],
  reportDefinition: {
    title: '声诱发闪光整合',
    headlineMetric: 'fissionDifference',
    summaryMetrics: ['fissionDifference', 'fusionDifference'],
    showProductIndex: false,
    disclaimer:
      '浏览器记录的软件时间不等于物理声光起点，各条件机会数少。实体扬声器及显示器时差、听视敏度和年龄均会影响结果。',
  },
}
