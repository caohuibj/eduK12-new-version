import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const voiceemotionEntry: CognitiveFrontendRegistryEntry = {
  testType: 'voiceemotion',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '普通话声音情绪辨认',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['keyboard', 'touch', 'pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新会中断本区组的材料和作答顺序。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'calmRate', label: '平静标签一致率', displayType: 'percentage' },
    { key: 'joyRate', label: '愉快标签一致率', displayType: 'percentage' },
    { key: 'sadRate', label: '难过标签一致率', displayType: 'percentage' },
    { key: 'angerRate', label: '生气标签一致率', displayType: 'percentage' },
  ],
  reportDefinition: {
    title: '普通话声音情绪辨认',
    headlineMetric: 'calmRate',
    summaryMetrics: ['calmRate', 'joyRate', 'sadRate', 'angerRate'],
    showProductIndex: false,
    disclaimer:
      '标签为制备时设定的目标语气，两种虚拟声线来自同一基声。真实情绪表达、不同真人声音和目标年龄可懂度仍需独立验证。',
  },
}
