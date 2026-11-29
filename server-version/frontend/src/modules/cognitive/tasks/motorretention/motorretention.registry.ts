import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const motorretentionEntry: CognitiveFrontendRegistryEntry = {
  testType: 'motorretention',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '动作序列技能学习与延迟保持',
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
    { key: 'trainingGain', label: '训练首末变化', displayType: 'number' },
    { key: 'retentionChange', label: '隔日保持变化', displayType: 'number' },
    { key: 'transferDifference', label: '练过与未练条件差', displayType: 'number' },
  ],
  reportDefinition: {
    title: '动作序列技能学习与延迟保持',
    headlineMetric: 'trainingGain',
    summaryMetrics: ['trainingGain', 'retentionChange', 'transferDifference'],
    showProductIndex: false,
    disclaimer:
      '仅支持同一登录学生的独立分配与原浏览器续做。睡眠、手部状态及间隔中的额外练习会影响解释。单访次不输出保持差值。',
  },
}
