import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const picturenarrationEntry: CognitiveFrontendRegistryEntry = {
  testType: 'picturenarration',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '无字图序口头叙事',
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
    { key: 'structure', label: '故事结构平均', displayType: 'number' },
    { key: 'sequence', label: '时序连贯平均', displayType: 'number' },
    { key: 'causal', label: '因果衔接平均', displayType: 'number' },
  ],
  reportDefinition: {
    title: '无字图序口头叙事',
    headlineMetric: 'structure',
    summaryMetrics: ['structure', 'sequence', 'causal'],
    showProductIndex: false,
    disclaimer:
      '两位评分人以去标识作品按锚点独立判定，由负责主试录入。语言接触、输入方式和评分者判断会影响结果；模拟样例仅验证流程，尚无真实评分者信度或年龄常模。',
  },
}
