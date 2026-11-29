import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const rhythmtappingEntry: CognitiveFrontendRegistryEntry = {
  testType: 'rhythmtapping',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '节拍同步与继续敲击',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard'],
    orientation: 'any',
    globalKeyboardCapture: true,
    resumeDisposition: 'trial-boundary-safe',
    resumeReason: '完整记录在当前浏览器保存，可从已保存的正式记录边界继续。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'estimatedAsynchronyMs', label: '跟拍绝对偏差（软件估计）', displayType: 'number' },
    { key: 'continuationCv', label: '无声段间隔变异系数', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '节拍同步与继续敲击',
    headlineMetric: 'estimatedAsynchronyMs',
    summaryMetrics: ['estimatedAsynchronyMs', 'continuationCv'],
    showProductIndex: false,
    disclaimer: '音频系统与键盘延迟会影响同步误差。当前仅有软件时钟证据，尚待目标设备实测与儿童试做。',
  },
}
