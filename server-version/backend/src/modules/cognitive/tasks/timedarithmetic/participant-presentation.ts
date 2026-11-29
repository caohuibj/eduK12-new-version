import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
import { metricInfo, primary, processKeys, disclaimer, timingGates } from './definitions'
const title='限时算术答案生成'
const nextStep='先看本次答了几题和错了几题，再对照时长与格式修正次数。'
const note=(label:string,text:string)=>({tier:'PILOT' as const,profileLabel:label,participantConclusion:'记录本次算出的正确结果及用时。',reportCaveats:[text,disclaimer],showProductIndex:false})
export const participantPresentations:CognitiveParticipantPresentationV1[]=[{
  schemaVersion:1,testType:'timedarithmetic',engineVersion:'1.0.0',scoringVersion:'1.0.0',presentationVersion:'3.0.0',title,
  metrics:metricInfo,experienceHeadline:'correctCount',hiddenMetrics:[],singleHiddenMetrics:[],disclaimer,practicalTips:[nextStep],suppressTips:false,
  protocols:{experience:note('体验版','60秒短程，只描述本次试做。'),standard:note('标准版','120秒正式计时。'),research:note('研究版','120秒正式计时，按材料档与输入方式分别阅读。')},
  reportReading:{version:'3.0.0',title:'时间里，你算对了几道题？',introduction:'你逐题算出结果并键入整数。这里把算错、输入格式提示和跳过分开记录。',
    summary:{template:'本次有效作答 {answeredCount} 题，算对 {correctCount} 题，折合每分钟 {correctPerMinute}。',metricKeys:['answeredCount','correctCount','correctPerMinute']},
    studentMetricKeys:primary,processMetricKeys:processKeys,withholdFlags:timingGates,metricGates:{correctPerMinute:timingGates,accuracy:timingGates,medianCorrectMs:timingGates},nextStep,
    chart:{kind:'metrics',metricKeys:['correctCount','errorCount','skippedCount']}, illustration:'rules',
    popular:{conceptTitle:'从算式到答案',concept:'同一个整数答案，可能是一下想出来的，也可能是一步步算出来的。完成一题还包括看清运算符号和把答案输入屏幕。',
      takeaway:'答对数和实际用时要一起看。',exampleTitle:'输入有误时还能修正',
      example:'假如算出12，却在输入框里写了“1.2”，画面会提示输入整数。修正后确认的数字才会与算式答案核对。',scene:'rules',
      frames:[{title:'看清算式',text:'先看数字和运算符号。'},{title:'算出整数',text:'直接想出或算出结果。'},{title:'输入确认',text:'确认前可修正，暂时不会的题可以跳过。'}],
      boundary:'练习程度、录入习惯和本次题目都会影响记录。不同年级材料之间还没有建立换算关系。',metricHelp:metricInfo},
    professional:{construct:'规定时间内按算术事实或运算程序生成正确整数答案的流畅性。',
      procedure:'三个课程材料档分别生成96道不重复算式。低年级每两道含一次加减；中、高年级每四道各含一次加减乘除。连续计时从首题出现时开始，体验60秒，标准与研究120秒。',
      interpretation:'答对题数按已确认且匹配服务器题键的整数累计。速率使用完整有效时长，答完96题按实际时间并标记材料上限。正确率分母仅含已确认的有效整数。格式提示是输入次数，同一题可以多次触发。',
      confounders:['不同课程进度、视力、输入与修正速度会影响正确数和用时。','正确题的用时含阅读和输入，无法分离策略或事实提取。'],
      metricNotes:Object.fromEntries(Object.entries(metricInfo).map(([key,info])=>[key,{definition:info.explanation,readingHint:'结合材料年级、分母、时长和中断情况阅读。'}])),
      configFields:[{key:'minimumGrade',label:'年级下限'},{key:'maximumGrade',label:'年级上限'},{key:'windowMs',label:'时限（毫秒）'},{key:'itemLimit',label:'算式上限'}]},
  },
}]
