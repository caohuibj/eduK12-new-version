import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const visualRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'sceneperspective',
  name: '场景视角选择',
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
    { key: 'zeroCount', label: '同位置（0°）有效题数', displayType: 'number' },
    { key: 'zeroCorrect', label: '同位置（0°）选对数', displayType: 'number' },
    { key: 'zeroAccuracy', label: '同位置（0°）正确率', displayType: 'percentage' },
    { key: 'quarterCount', label: '转到侧面（90°）有效题数', displayType: 'number' },
    { key: 'quarterCorrect', label: '转到侧面（90°）选对数', displayType: 'number' },
    { key: 'quarterAccuracy', label: '转到侧面（90°）正确率', displayType: 'percentage' },
    { key: 'oppositeCount', label: '转到对面（180°）有效题数', displayType: 'number' },
    { key: 'oppositeCorrect', label: '转到对面（180°）选对数', displayType: 'number' },
    { key: 'oppositeAccuracy', label: '转到对面（180°）正确率', displayType: 'percentage' },
    { key: 'shiftedCount', label: '改变视角有效题数', displayType: 'number' },
    { key: 'selfChoiceCount', label: '误选原位置图次数', displayType: 'number' },
    { key: 'selfChoiceRate', label: '转换题误选原位置图比例', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '场景视角选择',
    headlineMetric: 'validCount',
    summaryMetrics: ['zeroAccuracy', 'quarterAccuracy', 'oppositeAccuracy', 'selfChoiceRate'],
    showProductIndex: false,
    disclaimer: '地图理解、三维图形和近大远小的辨认都会影响成绩。数据描述本次三个物体和四个观察位置的任务。',
  },
}
