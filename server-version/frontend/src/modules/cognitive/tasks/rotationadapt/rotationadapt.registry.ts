import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./Task').then((m) => m.Task))
export const rotationadaptEntry: CognitiveFrontendRegistryEntry = {
  testType: 'rotationadapt',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '视觉反馈旋转适应',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'staged',
    inputs: ['pointer'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'trial-boundary-safe',
    resumeReason: '完整记录在当前浏览器保存，可从已保存的正式记录边界继续。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    { key: 'adaptationDeg', label: '旋转早晚误差差', displayType: 'number' },
    { key: 'aftereffectDeg', label: '撤除后效', displayType: 'number' },
  ],
  reportDefinition: {
    title: '视觉反馈旋转适应',
    headlineMetric: 'adaptationDeg',
    summaryMetrics: ['adaptationDeg', 'aftereffectDeg'],
    showProductIndex: false,
    disclaimer:
      '只适用遮挡手部的鼠标或数位笔装置。浏览器轨迹为归一化操作区坐标，尚待目标装置误差与重复性校准。',
  },
}
