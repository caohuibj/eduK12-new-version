import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const nineholepegEntry: CognitiveFrontendRegistryEntry = {
  testType: 'nineholepeg',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '九孔插板手部灵巧测验',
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
    { key: 'leftSeconds', label: '左手平均完成秒数', displayType: 'number' },
    { key: 'rightSeconds', label: '右手平均完成秒数', displayType: 'number' },
    { key: 'drops', label: '掉落总数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '九孔插板手部灵巧测验',
    headlineMetric: 'leftSeconds',
    summaryMetrics: ['leftSeconds', 'rightSeconds', 'drops'],
    showProductIndex: false,
    disclaimer: '不同板型、计时起止及手部活动限制影响可比性。时间仅代表本设备与该完整回合。',
  },
}
