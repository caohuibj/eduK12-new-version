import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const personorientationEntry: CognitiveFrontendRegistryEntry = {
  testType: 'personorientation',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '人物与自我定向分测验',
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
  ],
  reportDefinition: {
    title: '人物与自我定向分测验',
    headlineMetric: 'independent',
    summaryMetrics: ['independent', 'cued'],
    showProductIndex: false,
    disclaimer: '在场者不熟悉时该项目无法判定。语言、关系称谓和作答方式影响解释。',
  },
}
