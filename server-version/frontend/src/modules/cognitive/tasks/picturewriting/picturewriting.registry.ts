import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const picturewritingEntry: CognitiveFrontendRegistryEntry = {
  testType: 'picturewriting',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '图序引导中文短文写作',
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
    { key: 'content', label: '内容与题意平均', displayType: 'number' },
    { key: 'organization', label: '组织与衔接平均', displayType: 'number' },
    { key: 'language', label: '语言表达平均', displayType: 'number' },
  ],
  reportDefinition: {
    title: '图序引导中文短文写作',
    headlineMetric: 'content',
    summaryMetrics: ['content', 'organization', 'language'],
    showProductIndex: false,
    disclaimer:
      '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  },
}
