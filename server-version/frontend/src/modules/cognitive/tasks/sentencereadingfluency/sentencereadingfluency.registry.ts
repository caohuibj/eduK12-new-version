import { deferredCognitiveRunner } from '../../core/deferred-runner'
import type { CognitiveFrontendRegistryEntry } from '../../registry'
const Runner=deferredCognitiveRunner(()=>import('./ReadingTask').then(module=>module.ReadingTask))
export const readingRegistryEntry:CognitiveFrontendRegistryEntry={
  testType:'sentencereadingfluency',name:'分龄中文限时句子默读',engineVersion:'1.0.0',scoringVersion:'1.0.0',
  readiness:{category:'fixed-trial',inputs:['keyboard','pointer','touch'],orientation:'any',globalKeyboardCapture:true,resumeDisposition:'restart-required',
    resumeReason:'连续限时段和已呈现的句子不能靠试次编号恢复。',frozenMediaSlots:['instruction','example','stimulus']},
  RunnerComponent:Runner,prepareRunner:Runner.prepare,completionMode:'task',
  metricDefinitions:[{key:'netCharactersPerMinute',label:'每分钟校正字数',displayType:'number'},{key:'netSentencesPerMinute',label:'每分钟校正句数',displayType:'number'},
    {key:'errorRate',label:'已判断句子的错误率',displayType:'percentage'},{key:'effectiveSeconds',label:'实际时长（秒）',displayType:'number'},{key:'answeredCount',label:'已判断句数',displayType:'number'}],
  reportDefinition:{title:'分龄中文限时句子默读',showProductIndex:false,headlineMetric:'netCharactersPerMinute',summaryMetrics:['errorRate','answeredCount'],indexLabel:'本次记录',practicalTips:['对照本次答对与答错的句数阅读校正速度。'],disclaimer:'本次记录受题材、时限和操作影响，尚无同龄常模。'},
}
