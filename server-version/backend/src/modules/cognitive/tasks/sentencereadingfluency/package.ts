import type { RegistryEntry, CognitiveProfile, CognitiveProfileDefinition } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { readingConfigSchema, readingTrialSchema } from './schema'
import { scoreReading } from './scorer'
import { profileTiming, orderVersion, type ReadingConfig, type ReadingBlock } from './protocol'
import { readingMetrics, processKeys, disclaimer } from './definitions'

const profile = (key: CognitiveProfile): CognitiveProfileDefinition => ({
  profile:key, estimatedMinutes:key === 'experience' ? [2,4] : [4,6], configPatch:profileTiming(key),
  reportCaveats:[key === 'experience' ? '体验档使用60秒项目短程协议，不与180秒结果直接比较。' : '本档限时180秒，使用本项目分龄原创句库。标准档和研究档使用相同时限。'],
})
const entry: RegistryEntry<ReadingConfig, ReadingBlock> = {
  testType:'sentencereadingfluency', name:'分龄中文限时句子默读', engineVersion:'1.0.0', scoringVersion:'1.0.0', category:'academic_skills', recommendedForCreate:true,
  configSchema:readingConfigSchema, trialSchema:readingTrialSchema, score:scoreReading, finalSubmission:fixedCountFinalSubmission('totalTrials'),
  randomizationAlgorithmVersion:orderVersion, profileDefinitionVersion:'1.0.0', metricDefinitionVersion:'1.0.0', qualityDefinitionVersion:'1.0.0', reportDefinitionVersion:'3.0.0',
  profiles:{experience:profile('experience'), standard:profile('standard'), research:profile('research')},
  referenceEligibleMetricKeys:[], metricDefinitions:readingMetrics,
  qualityDefinitions:{
    interrupted:{key:'interrupted',label:'计时段中断',description:'正式计时段因页面隐藏或失焦提前结束，撤下速率解释。'},
    noJudgments:{key:'noJudgments',label:'没有真假判断',description:'没有作出可用于描述速度与准确性的真假判断。'},
    bankExhausted:{key:'bankExhausted',label:'已用尽材料',description:'计时结束前已走完48句，速率按实际时间计算，并受本档材料上限影响。'},
  },
  reportDefinition:{title:'分龄中文限时句子默读',showProductIndex:false,headlineMetric:'netCharactersPerMinute',primaryMetrics:['netCharactersPerMinute','errorRate','answeredCount'],secondaryMetrics:processKeys,disclaimer},
  executionSemantics:{
    legacyStatus:'DRAFT',
    protocol:{ schemaVersion:1,key:'sentencereadingfluency/1.0.0/1.0.0',version:'1.0.0',clock:'performance',randomizationAlgorithmVersion:orderVersion,
      trialEnvelopeVersion:1,phases:[{key:'test',persists:true,required:true}],measurementCriticalConfigPaths:['*'] },
    qualityEffects:{interrupted:'invalid',noJudgments:'invalid',bankExhausted:'limited'},
    metricCategories:Object.fromEntries(Object.keys(readingMetrics).map(key=>[key,'academic_skills'])),
  },
}
export const executionEntries = [entry] as unknown as RegistryEntry<unknown,unknown>[]
