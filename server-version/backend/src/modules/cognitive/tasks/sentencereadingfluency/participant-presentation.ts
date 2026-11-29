import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { disclaimer, readingMeasures, processKeys } from './definitions'
const nextStep='先看判断了多少句和答错多少句，再看校正后的速度。比较两次记录时，请核对材料年级和正式时限。'
export const participantPresentations: CognitiveParticipantPresentationV1[]=[{
  schemaVersion:1,presentationVersion:'3.0.0',testType:'sentencereadingfluency',engineVersion:'1.0.0',scoringVersion:'1.0.0',
  title:'限时句子默读',experienceHeadline:'netCharactersPerMinute',metrics:readingMeasures,hiddenMetrics:[],singleHiddenMetrics:[],
  suppressTips:false,practicalTips:[nextStep],disclaimer,
  protocols:{
    experience:{tier:'PILOT',profileLabel:'体验版',participantConclusion:'这次一分钟限时默读的记录。',reportCaveats:['体验版正式限时60秒。'],showProductIndex:false},
    standard:{tier:'PILOT',profileLabel:'标准版',participantConclusion:'这次三分钟限时默读的记录。',reportCaveats:['标准版正式限时180秒。'],showProductIndex:false},
    research:{tier:'PILOT',profileLabel:'研究版',participantConclusion:'这次三分钟限时默读的记录。',reportCaveats:['研究版正式限时180秒。原创材料未经标准化。'],showProductIndex:false},
  },
  reportReading:{
    version:'3.0.0',title:'在有限的时间里，你读了多少、判断得怎样？',
    introduction:'每道题都是一句日常生活中的话。你要默读并判断它是否符合常识。计时从第一句出现时开始。',
    summary:{template:'在 {effectiveSeconds} 的正式计时内，你判断了 {answeredCount} 句，其中 {correctCount} 句答对、{errorCount} 句答错。换算后，每分钟校正字数是 {netCharactersPerMinute}。',metricKeys:['effectiveSeconds','answeredCount','correctCount','errorCount','netCharactersPerMinute']},
    studentMetricKeys:['netCharactersPerMinute','errorRate','answeredCount'],processMetricKeys:processKeys,
    withholdFlags:['interrupted','noJudgments'],metricGates:{},nextStep,illustration:'sequence',
    chart:{kind:'metrics',metricKeys:['correctCount','errorCount','skippedCount']},
    popular:{conceptTitle:'读得快，也要读准',concept:'默读时，你要同时认字、理解整句的意思，再作出判断。较长的句子包含更多汉字。',
      takeaway:'错答会扣除该句所含的汉字。没来得及读到和明确答错会分别记录。',
      exampleTitle:'一词之差，意思可能不同',example:'读到一句关于物品用途的话，先读完整句，再决定它说得对不对。只看第一个词来猜，可能漏掉后面的意思。',
      scene:'sequence',frames:[{title:'默读',text:'从头到尾读完这一句话。'},{title:'判断',text:'想一想这句话是否符合常识。'},{title:'继续',text:'选择后进入下一句，正式计时连续进行。'}],
      boundary:'只有同年级材料和同一时限的记录才适合并列描述。这个任务不能评定阅读年龄。',metricHelp:readingMeasures},
    professional:{construct:'中文句子默读流畅性',procedure:'参照喻艳玲等（2023）100句、3分钟句子默读任务。本项目每个年级档有48句原创简体材料，真假各24；2句练习单独反馈。每8句的真假数平衡并依种子随机。体验60秒、标准和研究180秒；正式逐句连续呈现。',
      interpretation:'校正字/分钟为（答对句汉字数−答错句汉字数）/计时分钟，校正句/分钟同理。标点、跳过、尚未作答及未呈现均不计入判断。即使只作出一次判断，也保留足额计时时长。提前耗尽句库则按实际时长计算并标记材料上限。',
      confounders:['词频、句长、生活经验及真假常识与阅读速度共同影响成绩。','没有逐字眼动或朗读记录，不能将已判断句的全部文字认作逐字准确识读。','失焦或隐藏页面使本次连续计时中断，撤下个人速率反馈。'],
      metricNotes:Object.fromEntries(Object.entries(readingMeasures).map(([key,m])=>[key,{definition:m.explanation,readingHint:'结合年级材料、有效时长和错误次数阅读。'}])),
      configFields:[{key:'minimumGrade',label:'材料适用年级下限'},{key:'maximumGrade',label:'材料适用年级上限'},{key:'windowMs',label:'正式时限（毫秒）'},{key:'itemLimit',label:'材料句数上限'}],
    },
  },
}]
