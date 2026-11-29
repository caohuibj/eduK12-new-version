import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const visualRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'orthographicposition',
  name: '汉字部件位置判断',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  readiness: {
    category: 'visuospatial',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '中断后无法确认已观察的当前图像。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'validCount', label: '有效作答数', displayType: 'number' },
    { key: 'horizontalCount', label: '左右结构有效题数', displayType: 'number' },
    { key: 'horizontalCorrect', label: '左右结构选对数', displayType: 'number' },
    { key: 'horizontalAccuracy', label: '左右结构正确率', displayType: 'percentage' },
    { key: 'verticalCount', label: '上下结构有效题数', displayType: 'number' },
    { key: 'verticalCorrect', label: '上下结构选对数', displayType: 'number' },
    { key: 'verticalAccuracy', label: '上下结构正确率', displayType: 'percentage' },
    { key: 'illegalCount', label: '不合适位置有效题数', displayType: 'number' },
    { key: 'illegalAccepted', label: '误接纳数', displayType: 'number' },
    { key: 'illegalAcceptanceRate', label: '不合适位置误接纳率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '汉字部件位置判断',
    headlineMetric: 'validCount',
    summaryMetrics: ['horizontalAccuracy', 'verticalAccuracy', 'illegalAcceptanceRate'],
    showProductIndex: false,
    disclaimer:
      '题目只涉及八种部件在常见左右或上下两部件字中的位置。字形学习、阅读经验和视觉辨认都会影响本次记录。',
  },
}
