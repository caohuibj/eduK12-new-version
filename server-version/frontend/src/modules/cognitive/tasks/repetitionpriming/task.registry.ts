import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const primingRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'repetitionpriming',
  name: '知觉重复启动',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  readiness: {
    category: 'learning',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '重新播放已看过的物品会改变后续的辨认表现。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    {
      key: 'pairedCount',
      label: '完整匹配对数',
      displayType: 'number',
    },
    {
      key: 'seenAccuracy',
      label: '已见图辨认正确率',
      displayType: 'percentage',
    },
    {
      key: 'unseenAccuracy',
      label: '未见图辨认正确率',
      displayType: 'percentage',
    },
    {
      key: 'primingDifference',
      label: '已见减未见差值',
      displayType: 'number',
      unit: '个百分点',
    },
    {
      key: 'seenCorrect',
      label: '配对已见图选对数',
      displayType: 'number',
    },
    {
      key: 'unseenCorrect',
      label: '配对未见图选对数',
      displayType: 'number',
    },
    {
      key: 'exposureCount',
      label: '整图有效暴露数',
      displayType: 'number',
    },
    {
      key: 'seenUsable',
      label: '已见图可用作答数',
      displayType: 'number',
    },
    {
      key: 'unseenUsable',
      label: '未见图可用作答数',
      displayType: 'number',
    },
  ],
  reportDefinition: {
    title: '知觉重复启动',
    headlineMetric: 'pairedCount',
    summaryMetrics: ['seenAccuracy', 'unseenAccuracy', 'primingDifference'],
    showProductIndex: false,
    disclaimer:
      '阅读名称、物品熟悉度、刻意回忆、答题策略及偶然猜测均可能影响差值。小题量的一次测量不能代表稳定能力。',
  },
}
