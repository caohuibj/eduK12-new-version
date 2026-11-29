import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const endstategripEntry: CognitiveFrontendRegistryEntry = {
  testType: 'endstategrip',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '终态舒适性抓握规划',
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
    { key: 'redPlanRate', label: '红端入孔的预先适配率', displayType: 'percentage' },
    { key: 'bluePlanRate', label: '蓝端入孔的预先适配率', displayType: 'percentage' },
    { key: 'regrips', label: '中途换握次数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '终态舒适性抓握规划',
    headlineMetric: 'redPlanRate',
    summaryMetrics: ['redPlanRate', 'bluePlanRate', 'regrips'],
    showProductIndex: false,
    disclaimer: '该装置上的拇指朝上只是终态舒适的操作定义。握力、关节活动和杆的摆放均影响表现。',
  },
}
