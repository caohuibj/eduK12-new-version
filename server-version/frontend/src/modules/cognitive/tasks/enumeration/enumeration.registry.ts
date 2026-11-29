import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner = deferredCognitiveRunner(() => import('./EnumerationTask').then(module => module.EnumerationTask))
export const enumerationRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'enumeration', name: '短时点数判断', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  readiness: { category: 'visuospatial', inputs: ['keyboard','pointer','touch'], orientation: 'any', globalKeyboardCapture: false,
    resumeDisposition: 'restart-required', resumeReason: '显示校准和题内呈现阶段绑定至本次页面与作答。', frozenMediaSlots: ['instruction','example','stimulus'] },
  RunnerComponent: Runner, prepareRunner: Runner.prepare, completionMode: 'task',
  metricDefinitions: [
    { key: 'overallAccuracy', label: '点数相符比例', displayType: 'percentage' },
    { key: 'meanAbsoluteError', label: '平均相差点数', displayType: 'number' },
    { key: 'signedMeanError', label: '平均点数偏差', displayType: 'number' },
    { key: 'includedTrialCount', label: '纳入次数', displayType: 'number' },
    { key: 'excludedTrialCount', label: '排除次数', displayType: 'number' },
  ],
  reportDefinition: { title: '短时点数判断', showProductIndex: false, headlineMetric: 'overallAccuracy', summaryMetrics: ['meanAbsoluteError','includedTrialCount','signedMeanError'],
    indexLabel: '本次作答', practicalTips: ['先看纳入的次数，再看完全相符比例和平均相差点数。'], disclaimer: '结果只描述这次数量估计，未建立同龄常模。' },
}
