import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect,it } from 'vitest'
import { fieldScore } from '../../modules/cognitive/field-observation/score'
import { fieldKeys, type FieldKey } from '../../modules/cognitive/field-observation/protocol'
import type { Config, Observation } from '../../modules/cognitive/field-observation/record'
const golden=(key:FieldKey):{config:Config;randomSeed:string;trials:{trialIndex:number;payload:Observation}[]}=>JSON.parse(readFileSync(resolve('src/modules/cognitive/tasks',key,'fixtures/1.0.0-1.0.0.json'),'utf8')).cases[0].input
it('keeps front-end material, option order and server derivations bound to the same protocol',()=>{
 const server=readFileSync('src/modules/cognitive/field-observation/protocol.ts','utf8')
 const browser=readFileSync('../frontend/src/modules/cognitive/tasks/shared/field-observation/protocol.ts','utf8')
 expect(browser).toBe(server)
})
it.each(fieldKeys)('requires the actual frozen item order and excludes interrupted blocks for %s',key=>{
 const data=golden(key),row=data.trials[0].payload
 row.entries[0].id='wrong'
 expect(()=>fieldScore(key,data)).toThrow('项目次序')
 row.status='interrupted';row.entries=[]
 expect(fieldScore(key,data)).toMatchObject({metrics:{validItems:0,interrupted:1},qualityFlags:{noValid:true}})
})
it('checks the real reference date in the recorded IANA time zone and requires assessment purpose',()=>{
 const key='timeorientation',data=golden(key),row=data.trials[0].payload
 expect(fieldScore(key,data).metrics.dateErrorDays).toBe(1)
 row.setup.purpose='现场表现测量';expect(()=>fieldScore(key,data)).toThrow('个别发展评估')
 row.setup.purpose='个别发展评估';row.setup.zone='America/New_York'
 expect(()=>fieldScore(key,data)).toThrow('现场参照')
})
it('requires distinct observers and separately counts disagreements',()=>{
 const key='gestureimitation',data=golden(key),row=data.trials[0].payload
 expect(fieldScore(key,data)).toMatchObject({metrics:{disputed:1,meaningfulN:8},qualityFlags:{excluded:true}})
 row.setup.secondary=row.setup.primary;expect(()=>fieldScore(key,data)).toThrow('观察者')
})
it('withholds the threshold when one orientation has inadequate opportunities',()=>{
 const key='gratingorientation',data=golden(key),row=data.trials[0].payload
 row.entries[0]={...row.entries[0],status:'unavailable',values:[]}
 expect(fieldScore(key,data).metrics).toMatchObject({lowerMm:null,upperMm:null,validItems:23,unavailable:1})
 row.setup.forceMilliNewton=null
 expect(()=>fieldScore(key,data)).toThrow('标定压力')
})
it('preserves the other sensory channel and reports null for an unavailable channel',()=>{
 const key='smelltasteid',data=golden(key),row=data.trials[0].payload
 row.entries=row.entries.map(e=>e.id.startsWith('气味')?{...e,status:'unavailable',values:[]}:e)
 expect(fieldScore(key,data).metrics).toMatchObject({odorN:0,odorAccuracy:null,tasteN:4,tasteAccuracy:1})
})

it('retains the validated prefix before a stop without estimating an incomplete threshold', () => {
  const data = golden('gratingorientation')
  const row = data.trials[0].payload
  row.status = 'interrupted'
  row.stopReason = 'student'
  row.entries = row.entries.slice(0, 10)
  expect(fieldScore('gratingorientation', data).metrics).toMatchObject({
    validItems: 10, lowerMm: null, upperMm: null, interrupted: 1,
  })
  row.entries.reverse()
  expect(() => fieldScore('gratingorientation', data)).toThrow('次序')
})
