import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const runner = deferredCognitiveRunner(() => import('./ChoiceTask').then(module => module.ChoiceTask))
export const choiceRtRegistryEntry: CognitiveFrontendRegistryEntry = {
  testType: 'choicert', engineVersion: '1.0.0', scoringVersion: '1.0.0', name: '二选／四选反应时',
  RunnerComponent: runner, prepareRunner: runner.prepare, completionMode: 'task',
  readiness: {category:'timed-response', inputs:['keyboard','pointer','touch'], orientation:'any', globalKeyboardCapture:true,
    resumeDisposition:'restart-required', resumeReason:'正式刺激、反应与同一页面的帧时间绑定，中途离开后须重新施测。', frozenMediaSlots:['instruction','example','stimulus']},
  metricDefinitions: [
    { key:'twoMedianRtMs', label:'二选正确反应时中位数', displayType:'ms' },
    { key:'fourMedianRtMs', label:'四选正确反应时中位数', displayType:'ms' },
    { key:'fourMinusTwoMs', label:'四选减二选用时差', displayType:'ms' },
  ], reportDefinition: { title:'二选／四选反应时', headlineMetric:'twoMedianRtMs',
    summaryMetrics:['twoMedianRtMs','fourMedianRtMs','fourMinusTwoMs'], showProductIndex:false, disclaimer:'结果描述本次图形选择与操作。' },
}
