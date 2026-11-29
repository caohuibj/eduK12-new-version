import type { RegistryEntry, CognitiveProfile, CognitiveProfileDefinition } from '../../cognitive.types'
import { fixedCountFinalSubmission } from '../../v2/final-submission-budget'
import { timing,orderVersion,type Config,type Block } from './protocol'
import { configSchema,trialSchema } from './schema'
import { scoreArithmetic } from './scorer'
import { metricDefinitions,primary,disclaimer } from './definitions'
const profile=(key:CognitiveProfile):CognitiveProfileDefinition=>({profile:key,estimatedMinutes:key==='experience'?[2,4]:[3,5],configPatch:timing(key),
  reportCaveats:[key==='experience'?'体验档为60秒短程。':'本档为120秒计时。','不同年级与时限需要分别阅读。']})
export const executionEntries:RegistryEntry<Config,Block>[]=[{
  testType:'timedarithmetic',name:'分龄限时算术答案生成',category:'academic_skills',engineVersion:'1.0.0',scoringVersion:'1.0.0',
  configSchema,trialSchema,score:scoreArithmetic,randomizationAlgorithmVersion:orderVersion,recommendedForCreate:true,
  profileDefinitionVersion:'1.0.0',metricDefinitionVersion:'1.0.0',qualityDefinitionVersion:'1.0.0', reportDefinitionVersion:'3.0.0',
  finalSubmission:fixedCountFinalSubmission('totalTrials'),profiles:{experience:profile('experience'),standard:profile('standard'),research:profile('research')},
  metricDefinitions,referenceEligibleMetricKeys:[],qualityDefinitions:{
    interrupted:{key:'interrupted',label:'正式计时提前中断',description:'页面隐藏或失焦时封存已有过程记录，撤下正确率和速度解释。'},
    noAnswers:{key:'noAnswers',label:'没有确认有效答案',description:'本次没有提交可与题键对照的整数。'},
    bankExhausted:{key:'bankExhausted',label:'提前用尽材料',description:'96题均已处理，按末题操作时刻计时，速率受材料上限影响。'},
  },reportDefinition:{title:'分龄限时算术答案生成',headlineMetric:'correctCount',primaryMetrics:primary,secondaryMetrics:Object.keys(metricDefinitions).filter(key=>!primary.includes(key)),disclaimer,showProductIndex:false},
  executionSemantics:{legacyStatus:'DRAFT',protocol:{schemaVersion:1,key:'timedarithmetic/1.0.0/1.0.0',version:'1.0.0',clock:'performance',randomizationAlgorithmVersion:orderVersion,
    trialEnvelopeVersion:1,phases:[{key:'test',persists:true,required:true}],measurementCriticalConfigPaths:['*']},
    metricCategories:Object.fromEntries(Object.keys(metricDefinitions).map(key=>[key,'academic_skills'])),
    qualityEffects:{interrupted:'limited',noAnswers:'limited',bankExhausted:'limited'}},
}]
