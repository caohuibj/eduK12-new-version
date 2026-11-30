import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./SymbolQuantityTask').then(m => m.SymbolQuantityTask))
export const symbolQuantityEntry: CognitiveFrontendRegistryEntry = {
  testType: 'symbolquantity', engineVersion: '1.0.0', scoringVersion: '1.0.0', name: '数字与点阵双向匹配',
  RunnerComponent: runner, prepareRunner: runner.prepare, completionMode: 'task',
  readiness: { category: 'fixed-trial', inputs: ['keyboard','pointer','touch'], orientation: 'any', globalKeyboardCapture: true,
    resumeDisposition: 'restart-required', resumeReason: '练习与题目暴露状态无法在刷新后重建。', frozenMediaSlots: ['instruction','example','stimulus'] },
  metricDefinitions: [
    { key:'numberToDotsAccuracy', label:'数字选点阵正确率', displayType:'percentage' },
    { key:'dotsToNumberAccuracy', label:'点阵选数字正确率', displayType:'percentage' },
  ],
  reportDefinition: { title:'数字与点阵双向匹配', headlineMetric:'numberToDotsAccuracy', summaryMetrics:['numberToDotsAccuracy','dotsToNumberAccuracy'],
    showProductIndex:false, disclaimer:'仅描述本次2至9的精确数量匹配。未建立年龄常模。' },
}
