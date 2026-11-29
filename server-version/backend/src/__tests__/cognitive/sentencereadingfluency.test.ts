import {describe,expect,it} from 'vitest'
import { CognitiveScoringInputError } from '../../modules/cognitive/cognitive.types'
import { readingBanks,practiceItems,type GradeBand } from '../../modules/cognitive/tasks/sentencereadingfluency/bank'
import { hanCount,readingConfig,readingOrder, type ReadingBlock } from '../../modules/cognitive/tasks/sentencereadingfluency/protocol'
import { readingConfigSchema } from '../../modules/cognitive/tasks/sentencereadingfluency/schema'
import { scoreReading } from '../../modules/cognitive/tasks/sentencereadingfluency/scorer'
import { readingBlockFixture } from '../../modules/cognitive/tasks/sentencereadingfluency/__tests__/records'
import { executionEntries } from '../../modules/cognitive/tasks/sentencereadingfluency/package'
import { participantPresentations } from '../../modules/cognitive/tasks/sentencereadingfluency/participant-presentation'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { projectThreeLayerReport } from '../../modules/cognitive/v2/report'
import { buildQualityAssessment } from '../../modules/cognitive/v2/quality'
const config=readingConfig('g1-2','experience'),seed='g1-fixed-golden'
const score=(payload:ReadingBlock)=>scoreReading({config,randomSeed:seed,trials:[{trialIndex:0,payload}]})
describe('分龄中文限时句子默读',()=>{
  it('binds each unique bank to its grade, with balanced octets and disjoint practice',()=>{
    const all=Object.values(readingBanks).flat().concat(Object.values(practiceItems).flat())
    expect(new Set(all.map(r=>r.id)).size).toBe(150)
    expect(new Set(all.map(r=>r.text)).size).toBe(150)
    for(const band of Object.keys(readingBanks) as GradeBand[]){
      const order=readingOrder(band,seed)
      expect(order).toHaveLength(48)
      for(let i=0;i<48;i+=8)expect(order.slice(i,i+8).filter(r=>r.truth)).toHaveLength(4)
      expect(practiceItems[band].map(r=>r.truth).sort()).toEqual([false,true])
      expect(order.every(r=>hanCount(r.text)>0)).toBe(true)
    }
    expect(readingConfigSchema.safeParse({...config,gradeBand:'g5-6'}).success).toBe(false)
    expect(readingConfigSchema.safeParse({...config,windowMs:180000}).success).toBe(false)
  })
  it('subtracts only wrong judgments and includes the full clock even when most sentences were never reached',()=>{
    const result=score(readingBlockFixture(config,seed))
    expect(result.metrics).toMatchObject({netCharactersPerMinute:-1,netSentencesPerMinute:0,correctSentencesPerMinute:1,errorRate:.5,effectiveSeconds:60,
      correctCount:1,errorCount:1,answeredCount:2,correctCharacterCount:8,errorCharacterCount:9,skippedCount:1,unfinishedCount:1,unreachedCount:44})
    expect(result.qualityFlags).toEqual({interrupted:false,noJudgments:false,bankExhausted:false})
  })
  it('retains nulled rates for interruption or a zero denominator; one slow wrong answer remains interpretable',()=>{
    const block=readingBlockFixture(config,seed)
    block.rows=block.rows.slice(0,1)
    const t=block.rows[0]
    t.choice=!readingOrder(config.gradeBand,seed)[0].truth;t.actionMs=59999
    expect(score(block).metrics).toMatchObject({netCharactersPerMinute:-8,netSentencesPerMinute:-1,errorRate:1,effectiveSeconds:60})
    t.action='unfinished';t.actionMs=null;t.choice=null
    expect(score(block)).toMatchObject({metrics:{netCharactersPerMinute:null,netSentencesPerMinute:null,errorRate:null,errorCount:0},qualityFlags:{noJudgments:true}})
    block.endReason='window_blur';block.interrupted=true;block.endedAtPerfMs=block.startedAtPerfMs+10500;block.responseDurationMs=10500
    expect(score(block)).toMatchObject({metrics:{effectiveSeconds:10.5,netCharactersPerMinute:null},qualityFlags:{interrupted:true}})
  })
  it('rejects late judgments, early finish, forged sequence, duplicate or out-of-order rows',()=>{
    const base=readingBlockFixture(config,seed)
    for(const edit of [
      (b:ReadingBlock)=>{b.rows[1].actionMs=config.windowMs},
      (b:ReadingBlock)=>{b.rows[1].itemId=b.rows[0].itemId},
      (b:ReadingBlock)=>{b.rows[1].onsetMs=3},
      (b:ReadingBlock)=>{b.endReason='bank_exhausted'},
      (b:ReadingBlock)=>{b.responseDurationMs=1000},
      (b:ReadingBlock)=>{b.endedAtPerfMs=b.startedAtPerfMs+11000},
      (b:ReadingBlock)=>{b.rows[2].choice=true},
    ]){
      const block=structuredClone(base);edit(block)
      expect(()=>score(block)).toThrow(CognitiveScoringInputError)
    }
  })
  it('explicitly marks a genuine bank ceiling and uses the last observed response as its denominator',()=>{
    const block=readingBlockFixture(config,seed)
    block.rows=readingOrder(config.gradeBand,seed).map((r,i)=>({itemId:r.id,onsetMs:i*500,choice:r.truth,action:'judgment',actionMs:(i+1)*500}))
    block.endReason='bank_exhausted';block.responseDurationMs=24000;block.endedAtPerfMs=block.startedAtPerfMs+24000
    expect(score(block)).toMatchObject({metrics:{effectiveSeconds:24,answeredCount:48,correctSentencesPerMinute:120,errorRate:0,unreachedCount:0},qualityFlags:{bankExhausted:true}})
  })
  it('projects the actual R3 report with negative corrected counts, grade and denominator; hides invalid results',()=>{
    const entry=executionEntries[0],definition=buildCognitiveV2TaskDefinition(entry),presentation=participantPresentations[0]
    const result=score(readingBlockFixture(config,seed))
    const input={testType:entry.testType,engineVersion:entry.engineVersion,scoringVersion:entry.scoringVersion,configVersion:'1.0.0-g1-2',
      protocolSignature:'test',config,profile:'experience' as const,definition:definition.report,participantPresentation:presentation,
      metrics:result.metrics,metricDefinitions:definition.metrics,qualityDefinitions:definition.quality,
      score:{metrics:result.metrics,quality:buildQualityAssessment({flags:result.qualityFlags,definitions:definition.quality}),audit:{trialCount:1,scorerVersion:'1.0.0'}}}
    const report=projectThreeLayerReport(input)
    expect(report.reading?.feedback.summary).toContain('-1')
    expect(report.reading?.professional?.parameters.map(r=>r.value)).toContain('2')
    expect(report.reading?.professional?.metrics.some(r=>r.key==='unfinishedCount')).toBe(true)
    const flagged={...input.score,quality:buildQualityAssessment({flags:{interrupted:true},definitions:definition.quality})}
    expect(projectThreeLayerReport({...input,score:flagged}).headline).toEqual([])
  })
})
