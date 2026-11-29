import { describe,it,expect } from 'vitest'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { runAuthoritativeScorer } from '../../modules/cognitive/v2/authoritative-scorer'
import { projectThreeLayerReport } from '../../modules/cognitive/v2/report'
import type { RegistryEntry } from '../../modules/cognitive/cognitive.types'
import { answer,formalItems,practiceItems,gradeNames,makeConfig,versionFor,type Band,type Block } from '../../modules/cognitive/tasks/timedarithmetic/protocol'
import { trialSchema,configSchema } from '../../modules/cognitive/tasks/timedarithmetic/schema'
import { scoreArithmetic } from '../../modules/cognitive/tasks/timedarithmetic/scorer'
import { executionEntries } from '../../modules/cognitive/tasks/timedarithmetic/package'
import { participantPresentations } from '../../modules/cognitive/tasks/timedarithmetic/participant-presentation'
import { seeds } from '../../modules/cognitive/tasks/timedarithmetic/seeds'
import fixture from '../../modules/cognitive/tasks/timedarithmetic/fixtures/1.0.0-1.0.0.json'

const input=fixture.cases[0].input
const config=configSchema.parse(input.config),seed=input.randomSeed
const fresh=()=>trialSchema.parse(input.trials[0].payload)
const run=(block:Block)=>scoreArithmetic({config,randomSeed:seed,trials:[{trialIndex:0,payload:block}]})
describe('timed direct arithmetic generation',()=>{
  it('reproduces the independent golden and distinguishes wrong, corrected format, skipped and unseen',()=>{
    expect(run(fresh())).toEqual(fixture.cases[0].expected)
    expect(run(trialSchema.parse(fixture.cases[2].input.trials[0].payload))).toEqual(fixture.cases[2].expected)
    const block=fresh()
    for(const row of block.rows) if(row.action==='answer') row.digits='999'
    expect(run(block).metrics).toMatchObject({correctCount:0,answeredCount:3,accuracy:0,correctPerMinute:0,medianCorrectMs:null,invalidInputCount:1})
  })
  it('pins three bands with separate practice, no duplicate equations and an evenly balanced prefix by group',()=>{
    for(const band of Object.keys(gradeNames) as Band[]) for(const randomSeed of ['班级A','独立材料']) {
      const order=formalItems(band,randomSeed),ids=new Set(order.map(q=>q.id))
      expect(ids.size).toBe(96)
      expect(practiceItems(band).every(q=>!ids.has(q.id))).toBe(true)
      expect(order.every(q=>Number.isInteger(answer(q))&&answer(q)>=0&&answer(q)<=999)).toBe(true)
      const ops=band==='g1-2'?2:4
      for(let i=0;i<order.length;i+=ops) expect(new Set(order.slice(i,i+ops).map(q=>q.op)).size).toBe(ops)
      if(band==='g1-2') expect(order.every(q=>answer(q)<=20 && Math.max(q.a,q.b)<=20)).toBe(true)
      expect(seeds.find(s=>s.configVersion===versionFor(band))?.config).toEqual(makeConfig(band,'standard'))
    }
  })
  it('checks frozen input, deadline and chronological facts before assigning correctness',()=>{
    for(const mutate of [
      (b:Block)=>{b.gradeBand='g3-4'},(b:Block)=>{b.rows[1].itemId=b.rows[0].itemId},
      (b:Block)=>{b.rows[0].onsetMs=1},(b:Block)=>{b.rows[1].onsetMs=1700},
      (b:Block)=>{b.rows[0].actionMs=60000},(b:Block)=>{b.rows[0].digits='1e2'},
      (b:Block)=>{b.rows[2].digits='0'},(b:Block)=>{b.rows[4].actionMs=13700},
      (b:Block)=>{b.endReason='bank_exhausted'},
    ]) {const b=fresh();mutate(b);expect(()=>run(b)).toThrow()}
    expect(configSchema.safeParse({...config,maximumGrade:6}).success).toBe(false)
    expect(configSchema.safeParse({...config,windowMs:120000}).success).toBe(false)
    expect(()=>scoreArithmetic({config,randomSeed:seed,trials:[]})).toThrow('一个正式计时段')
  })
  it('uses actual elapsed time on completing all equations and withholds interruption-sensitive estimates',()=>{
    const order=formalItems(config.gradeBand,seed)
    const block=fresh();block.endReason='bank_exhausted';block.endedAtPerfMs=block.startedAtPerfMs+48000
    block.rows=order.map((item,i)=>({itemId:item.id,onsetMs:i*500,action:'answer',digits:String(answer(item)),actionMs:(i+1)*500,invalidInputs:0}))
    expect(run(block)).toMatchObject({metrics:{correctCount:96,correctPerMinute:120,accuracy:1,effectiveSeconds:48,unreachedCount:0},qualityFlags:{bankExhausted:true}})
    const interrupted=fresh();interrupted.endReason='window_blur';interrupted.endedAtPerfMs=interrupted.startedAtPerfMs+15000
    expect(run(interrupted)).toMatchObject({metrics:{correctCount:2,effectiveSeconds:15,medianCorrectMs:null,accuracy:null,correctPerMinute:null},qualityFlags:{interrupted:true}})
  })
  it('projects the frozen two-audience reading and withholds unavailable rates without replacing them with zero',()=>{
    const def=buildCognitiveV2TaskDefinition(executionEntries[0] as unknown as RegistryEntry<unknown,unknown>)
    const snapshot=createSessionConfigSnapshot({definition:def,config,configVersion:versionFor(config.gradeBand),frozenAt:new Date('2026-01-01T00:00:00Z')})
    for(const idx of [0,2]) {
      const payload=trialSchema.parse(fixture.cases[idx].input.trials[0].payload)
      const trials=[createTrialEnvelope({trialIndex:0,phase:'test',payload,startedAtPerfMs:1000,endedAtPerfMs:61170})]
      const score=runAuthoritativeScorer({definition:def,session:snapshot,trials,randomSeed:seed})
      const report=projectThreeLayerReport({...fixture.identity,configVersion:snapshot.configVersion,protocolSignature:snapshot.protocolSignature,profile:'experience',config,
        participantPresentation:participantPresentations[0],definition:def.report,metricDefinitions:def.metrics,qualityDefinitions:def.quality,score,metrics:score.metrics})
      expect(report.reading?.professional?.parameters).toContainEqual({label:'年级上限',value:'2'})
      if(!idx) {
        expect(report.reading?.feedback.summary).toContain('2 题/分钟')
        expect(report.detail.find(m=>m.key==='accuracy')?.formatted).toBe('67%')
      } else {
        expect(report.reading?.interpretation.state).toBe('withheld')
        expect(report.reading?.professional?.metrics.some(m=>m.key==='correctPerMinute')).toBe(false)
        expect(report.detail.find(m=>m.key==='unfinishedCount')?.value).toBe(1)
      }
    }
  })
})
