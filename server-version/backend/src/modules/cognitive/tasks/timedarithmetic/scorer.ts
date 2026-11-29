import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { answer, formalItems, type Block, type Config } from './protocol'
import { configSchema, trialSchema } from './schema'
function requireFact(value:boolean,message:string):asserts value {
  if(!value) throw new CognitiveScoringInputError(message)
}
export function scoreArithmetic({config,trials,randomSeed}:{config:Config;trials:ScoringTrial<Block>[];randomSeed?:string}) {
  requireFact(configSchema.safeParse(config).success,'算术配置与冻结协议不符')
  requireFact(!!randomSeed && randomSeed.length<=256,'缺少冻结种子')
  requireFact(trials.length===1 && trials[0].trialIndex===0,'限时算术须有一个正式计时段')
  const block=trialSchema.parse(trials[0].payload)
  const order=formalItems(config.gradeBand,randomSeed!)
  requireFact(block.gradeBand===config.gradeBand,'年级与冻结材料不符')
  const elapsed=block.endedAtPerfMs-block.startedAtPerfMs
  const deadline=block.endReason==='deadline',exhausted=block.endReason==='bank_exhausted'
  const interrupted=block.endReason==='window_blur'||block.endReason==='visibility_lost'
  requireFact(elapsed>=0 && (deadline ? elapsed>=config.windowMs : elapsed<config.windowMs),'时限与结束原因不符')
  const duration=deadline ? config.windowMs : elapsed
  requireFact(block.rows[0].onsetMs===0,'首题出现时开始计时')
  let previous=0,wrong=0,skipped=0,unfinished=0,invalid=0
  const correctTimes:number[]=[]
  for(const [i,row] of block.rows.entries()) {
    const item=order[i]
    requireFact(row.itemId===item.id,'算式与冻结种子或年级不符')
    requireFact(row.onsetMs>=previous && row.onsetMs<=duration && row.onsetMs<config.windowMs,'题目呈现超出计时段')
    invalid+=row.invalidInputs
    if(row.action==='unfinished') {
      requireFact(i===block.rows.length-1 && row.actionMs===null && row.digits===null,'未答只能出现在末题')
      unfinished++
      continue
    }
    requireFact(row.actionMs!==null && row.actionMs>=row.onsetMs && row.actionMs<=duration && row.actionMs<config.windowMs,'作答时间超出计时段')
    previous=row.actionMs
    if(row.action==='skip') {
      requireFact(row.digits===null,'跳过不能计入有效数字答案')
      skipped++;continue
    }
    requireFact(row.digits!==null,'已确认答案缺少数字')
    if(Number(row.digits)===answer(item)) correctTimes.push(row.actionMs-row.onsetMs)
    else wrong++
  }
  const complete=block.rows.length===order.length && unfinished===0
  requireFact(exhausted===complete,'题库结束与已作答记录不符')
  // Deadline or blur can fall between two painted questions.
  requireFact(!exhausted || (duration>0 && previous===duration),'题库用尽须在最后操作时结束')
  const correct=correctTimes.length,answered=correct+wrong, usable=answered>0&&!interrupted&&duration>0
  if(usable) requireFact(Number.isFinite(correct*60000/duration),'有效时长不能形成有限速率')
  const sorted=correctTimes.sort((a,b)=>a-b),mid=Math.floor(correct/2)
  return {score:0,showProductIndex:false,metrics:{
    correctCount:correct,answeredCount:answered,errorCount:wrong,skippedCount:skipped,unfinishedCount:unfinished,
    unreachedCount:order.length-block.rows.length,invalidInputCount:invalid,effectiveSeconds:duration/1000,
    accuracy:usable?correct/answered:null,correctPerMinute:usable?correct*60000/duration:null,
    medianCorrectMs:usable && correct ? (correct%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2) : null,
  },qualityFlags:{interrupted,noAnswers:answered===0,bankExhausted:exhausted}}
}
