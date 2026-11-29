import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'

const runner = deferredCognitiveRunner(() => import('./FractionRelationsTask').then(module => module.FractionRelationsTask))
export const fractionRelationsEntry: CognitiveFrontendRegistryEntry = {
  testType: 'fractionrelations', engineVersion: '1.0.0', scoringVersion: '1.0.0', name: '分数大小与等值关系',
  RunnerComponent: runner, prepareRunner: runner.prepare, completionMode: 'task',
  readiness: { category: 'staged', inputs: ['keyboard', 'touch', 'pointer'], orientation: 'any', globalKeyboardCapture: true,
    resumeDisposition: 'restart-required', resumeReason: '刷新后不能复原练习阶段和当前题的中断记录。', frozenMediaSlots: ['instruction', 'example', 'stimulus'] },
  metricDefinitions: [{ key: 'magnitudeAccuracy', label: '不等值分数比较正确率', displayType: 'percentage' },
    { key: 'equivalenceAccuracy', label: '等值分数识别正确率', displayType: 'percentage' }],
  reportDefinition: { title: '分数大小与等值关系', headlineMetric: 'magnitudeAccuracy',
    summaryMetrics: ['magnitudeAccuracy', 'equivalenceAccuracy'], showProductIndex: false,
    disclaimer: '结果仅描述本次正真分数判断。当前版本尚无年龄常模。' },
}
