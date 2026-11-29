import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const visualRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'fragmentedobjects',
  name: '不完整物体辨认',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  completionMode: 'task',
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '中断后无法确认已观察的当前图像。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'validCount', label: '有效完成图数', displayType: 'number' },
    { key: 'fragmentCount', label: '补全图有效题数', displayType: 'number' },
    { key: 'recognizedCount', label: '补全图认出数', displayType: 'number' },
    { key: 'unrecognizedCount', label: '完整后仍未认出数', displayType: 'number' },
    { key: 'medianFirstLevel', label: '首次认出的中位级别', displayType: 'number' },
    { key: 'wholeCount', label: '独立整图有效题数', displayType: 'number' },
    { key: 'wholeCorrect', label: '独立整图命名正确数', displayType: 'number' },
    { key: 'wholeAccuracy', label: '独立整图命名正确率', displayType: 'percentage' },
    { key: 'firstAt1', label: '第1级首次认出数', displayType: 'number' },
    { key: 'firstAt2', label: '第2级首次认出数', displayType: 'number' },
    { key: 'firstAt3', label: '第3级首次认出数', displayType: 'number' },
    { key: 'firstAt4', label: '第4级首次认出数', displayType: 'number' },
    { key: 'verbatimCount', label: '由他人照录图数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '不完整物体辨认',
    headlineMetric: 'validCount',
    summaryMetrics: ['medianFirstLevel', 'recognizedCount', 'wholeAccuracy'],
    showProductIndex: false,
    disclaimer:
      '物品熟悉度、称呼、文字输入和可见线索都会影响成绩。级别为本题本的有序等级，尚缺儿童试测、常模与诊断效度。',
  },
}
