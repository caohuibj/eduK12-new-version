import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const creativerevisionEntry: CognitiveFrontendRegistryEntry = {
  testType: 'creativerevision',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '创意评鉴与方案修订',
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
    { key: 'fit', label: '适切性平均', displayType: 'number' },
    { key: 'improvement', label: '改进幅度平均', displayType: 'number' },
    { key: 'originality', label: '题目特定新意平均', displayType: 'number' },
  ],
  reportDefinition: {
    title: '创意评鉴与方案修订',
    headlineMetric: 'fit',
    summaryMetrics: ['fit', 'improvement', 'originality'],
    showProductIndex: false,
    disclaimer:
      '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  },
}
