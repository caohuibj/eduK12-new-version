import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./PitchDiscriminationTask').then((m) => m.PitchDiscriminationTask))
export const pitchdiscriminationEntry: CognitiveFrontendRegistryEntry = {
  testType: 'pitchdiscrimination',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  name: '纯音频率辨别',
  RunnerComponent: runner,
  prepareRunner: runner.prepare,
  completionMode: 'task',
  readiness: {
    category: 'fixed-trial',
    inputs: ['keyboard', 'pointer', 'touch'],
    orientation: 'any',
    globalKeyboardCapture: false,
    resumeDisposition: 'restart-required',
    resumeReason: '刷新后无法重建题内听音暴露。',
    frozenMediaSlots: ['instruction', 'example', 'stimulus'],
  },
  metricDefinitions: [
    {
      key: 'fineAccuracy',
      label: '2%频差正确率',
      displayType: 'percentage',
    },
    {
      key: 'middleAccuracy',
      label: '5%频差正确率',
      displayType: 'percentage',
    },
    {
      key: 'wideAccuracy',
      label: '12%频差正确率',
      displayType: 'percentage',
    },
  ],
  reportDefinition: {
    title: '纯音频率辨别',
    headlineMetric: 'fineAccuracy',
    summaryMetrics: ['fineAccuracy', 'middleAccuracy', 'wideAccuracy'],
    showProductIndex: false,
    disclaimer: '这是固定频差下的正确率。没有自适应测阈、声压校准或儿童听力常模。',
  },
}
