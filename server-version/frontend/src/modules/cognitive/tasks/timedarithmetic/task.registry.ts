import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner=deferredCognitiveRunner(()=>import('./ArithmeticTask').then(m=>m.ArithmeticTask))
export const arithmeticRegistryEntry:CognitiveFrontendRegistryEntry={
  testType:'timedarithmetic',name:'分龄限时算术答案生成',engineVersion:'1.0.0',scoringVersion:'1.0.0',RunnerComponent:Runner,prepareRunner:Runner.prepare,completionMode:'task',
  readiness:{category:'fixed-trial',inputs:['keyboard','pointer','touch'],orientation:'any',globalKeyboardCapture:false,
    resumeDisposition:'restart-required',resumeReason:'作答与连续计时段绑定，离开页面后无法恢复同一时钟。',frozenMediaSlots:['instruction','example','stimulus']},
  metricDefinitions:[{key:'correctCount',label:'答对题数',displayType:'number'},{key:'correctPerMinute',label:'每分钟答对题数',displayType:'number'},
    {key:'accuracy',label:'已答题正确率',displayType:'percentage'},{key:'answeredCount',label:'有效作答题数',displayType:'number'}],
  reportDefinition:{title:'分龄限时算术答案生成',headlineMetric:'correctCount',summaryMetrics:['correctPerMinute','accuracy','answeredCount'],showProductIndex:false,
    disclaimer:'结果描述本次年级材料、时限及输入条件下的算术作答。'},
}
