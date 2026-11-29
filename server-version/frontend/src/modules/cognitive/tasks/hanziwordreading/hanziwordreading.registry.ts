import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./OralReadingTask').then((module) => module.OralReadingTask))
export const oralRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'hanziwordreading',
  name: '分年级汉字字词认读',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '已向学生出示的字卡及主试现场判断无法重建。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  RunnerComponent: Runner,
  prepareRunner: Runner.prepare,
  completionMode: 'task',
  metricDefinitions: [
    { key: 'acceptedRate', label: '独立认读正确率（含自纠）', displayType: 'percentage' },
    { key: 'acceptedCount', label: '正确张数（含自纠）', displayType: 'number' },
    { key: 'countableCount', label: '可计分张数', displayType: 'number' },
  ],
  reportDefinition: {
    title: '分年级汉字字词认读',
    showProductIndex: false,
    headlineMetric: 'acceptedRate',
    summaryMetrics: ['acceptedCount', 'countableCount'],
    indexLabel: '本次记录',
    practicalTips: ['结合本次使用的字表、语言背景以及教师对自我纠正的观察阅读。'],
    disclaimer: '本次材料尚无年级常模，不能据此诊断阅读困难。',
  },
}
