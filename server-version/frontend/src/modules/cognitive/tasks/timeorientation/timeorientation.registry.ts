import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const timeorientationEntry: CognitiveFrontendRegistryEntry = {
  testType: 'timeorientation',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '现实时间定向分测验',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '中途刷新可能丢失尚未核对完的现场观察，请主试重新安排。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'independent', label: '独立正确项目数', displayType: 'number' },
    { key: 'cued', label: '经提示正确项目数', displayType: 'number' },
    { key: 'dateErrorDays', label: '无提示日期绝对偏差（天）', displayType: 'number' },
  ],
  reportDefinition: {
    title: '现实时间定向分测验',
    headlineMetric: 'independent',
    summaryMetrics: ['independent', 'cued', 'dateErrorDays'],
    showProductIndex: false,
    disclaimer: '相邻日期跨午夜、语言或日历经验可能影响作答。试测没有年龄常模。',
  },
}
