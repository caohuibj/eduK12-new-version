import type { CognitiveParticipantPresentationV1 } from '../../participant-presentation.types'
const metrics: CognitiveParticipantPresentationV1['metrics'] = {}
for (const [key, label] of [['numberToDots','数字选点阵'], ['dotsToNumber','点阵选数字']]) {
  metrics[key + 'Accuracy'] = { label:label + '正确率', explanation:label + '时选对的题数除以该方向未中断的题数。部分跳过仍计入分母，整个方向没有回答时不估计。',valueUnit:'ratio' }
  metrics[key + 'Correct'] = { label:label + '答对数', explanation:label + '时选到与目标精确数量相等的选项数。',valueUnit:'count' }
  metrics[key + 'Valid'] = { label:label + '有效题数', explanation:label + '时没有切屏或失焦的题数，含主动跳过题。',valueUnit:'count' }
  metrics[key + 'Answered'] = { label:label + '已答题数', explanation:label + '时确实选择了一个选项的未中断题数。',valueUnit:'count' }
}
metrics.scheduledTrials = { label:'正式题数',explanation:'全部正式题的数量，不含练习。',valueUnit:'count' }
metrics.interruptedTrials = { label:'中断题数',explanation:'切屏或失焦的题已从该方向的分子分母排除。',valueUnit:'count' }
metrics.skippedTrials = { label:'主动跳过题数',explanation:'未中断且选择暂时不会的题。',valueUnit:'count' }
const disclaimer = '本次结果描述两种方向的精确数量匹配，尚无本地年龄常模。'
const nextStep = '把两种方向的答对数和实际题数放在一起看。也可摆出几件小物品，先说是几个，再反过来按指定数量取出物品。'
const main = ['numberToDotsAccuracy','dotsToNumberAccuracy','numberToDotsCorrect','dotsToNumberCorrect']
const extra = Object.keys(metrics).filter(k => !main.includes(k))
const protocols = (n: number, label: string) => ({ tier:'PILOT' as const,profileLabel:label,showProductIndex:false,
  participantConclusion:'分别看数字选点、点选数字时的本次作答。',reportCaveats:['每种方向各' + n + '题。',disclaimer] })
export const participantPresentations: CognitiveParticipantPresentationV1[] = [{
  schemaVersion:1,testType:'symbolquantity',engineVersion:'1.0.0',scoringVersion:'1.0.0',presentationVersion:'3.0.0',
  title:'数字与点阵双向匹配',metrics,hiddenMetrics:[],singleHiddenMetrics:[],disclaimer,practicalTips:[nextStep],suppressTips:false,
  protocols:{experience:protocols(8,'体验版'),standard:protocols(16,'正式版'),research:protocols(24,'研究版')},
  reportReading:{
    version:'3.0.0',title:'同一个数，两种表示',introduction:'有时先看到数字，去找点数；有时先看到点，要选相应的数字。两种方向分别记录。',
    summary:{template:'从数字找点阵，实际回答 {numberToDotsAnswered} 题，答对 {numberToDotsCorrect} 题。从点阵找数字，实际回答 {dotsToNumberAnswered} 题，答对 {dotsToNumberCorrect} 题。',metricKeys:['numberToDotsAnswered','numberToDotsCorrect','dotsToNumberAnswered','dotsToNumberCorrect']},
    studentMetricKeys:main,processMetricKeys:extra,withholdFlags:['noUsableAnswers'],metricGates:{},nextStep,
    chart:{kind:'metrics',metricKeys:['numberToDotsAccuracy','dotsToNumberAccuracy']},
    popular:{conceptTitle:'数字和几件东西能对上吗',concept:'同样是四个点，不管排在哪里、点有多大，都可以用数字4表示。',
      takeaway:'如果一个方向比另一个方向更容易，可看看自己是怎样认数字、数点和作选择的。',
      exampleTitle:'四颗扣子',example:'看到4，从三堆扣子里找四颗的一堆。反过来，看到四颗扣子，从三个数字里选4。',scene:'sequence',
      frames:[{title:'看看目标',text:'先看清题目给的是数字还是点阵。'},{title:'确认个数',text:'可以按行一个个数，避免重复。'},{title:'找一样多的',text:'选择数量正好相等的那一项。'}],
      boundary:'本次没有倒计时，结果不能用来判断你辨数的速度或算术水平。',metricHelp:Object.fromEntries(main.map(k => [k,{label:metrics[k].label,explanation:metrics[k].explanation!}]))},
    professional:{construct:'阿拉伯数字和小范围精确数量之间的双向映射。',
      procedure:'每16题构成一个平衡区组。2至9在两个方向各出现一次，三项选择，数量相邻干扰。每个方向等点径与近似等总点面积两种显示各4题。',
      interpretation:'按方向使用答对数/未中断计划题数。跳过保留在局部分母中，单方向全部未作答则保留次数而不估计正确率。答题量低于该方向计划数的一半时提示样本少。',
      confounders:['允许逐点计数，结果同时受点数熟练度、扫描和视觉可辨性影响。','密度、排列和设备呈现条件仍会产生影响。','体验档分方向仅8题，不能从单次差值推断稳定优势。'],
      metricNotes:Object.fromEntries(Object.entries(metrics).map(([k,m])=>[k,{definition:m.explanation!,readingHint:'同读对应方向有效题数、已答数和答对数。'}])),
      configFields:[{key:'totalTrials',label:'正式题数'},{key:'stimulusSetVersion',label:'刺激版本'}]},
  },
}]
