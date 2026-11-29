import { CognitiveScoringInputError } from '../../modules/cognitive/cognitive.types'
import { describe, expect, it } from 'vitest'
import { enumerationConfig, enumerationPlan } from '../../modules/cognitive/tasks/enumeration/protocol'
import { enumerationConfigSchema, enumerationTrialSchema } from '../../modules/cognitive/tasks/enumeration/schema'
import { scoreEnumeration } from '../../modules/cognitive/tasks/enumeration/scorer'
import { enumerationRecord } from '../../modules/cognitive/tasks/enumeration/__tests__/records'

const seed = 'test-frozen-sequence'
const config = enumerationConfig('experience')
const makeTrials = (interrupted = false) => Array.from({length:25}, (_, trialIndex) => ({ trialIndex, payload: enumerationRecord(config, seed, trialIndex, 0, interrupted) }))
describe('masked enumeration', () => {
  it('freezes all quantities in each research block and isolates practice RNG', () => {
    const research = enumerationConfig('research')
    for (let block = 0; block < 4; block++) {
      const values = Array.from({length:25}, (_,i) => enumerationPlan(research,seed,block*25+i).targetValue)
      for (const q of [5,6,7,8,9]) expect(values.filter(v=>v===q)).toHaveLength(5)
    }
    const before = enumerationPlan(config,seed,0)
    expect([0,1,2].map(i=>enumerationPlan(config,seed,i,'practice').targetValue)).toEqual([3,4,5])
    expect(enumerationPlan(config,seed,0)).toEqual(before)
    expect(() => enumerationPlan(config,seed,25)).toThrow()
    expect(enumerationConfigSchema.safeParse({...config, blocks:4}).success).toBe(false)
    expect(enumerationConfigSchema.safeParse({...config,stimulusRecipe:{...config.stimulusRecipe,formalExposureMs:100}}).success).toBe(false)
  })
  it('records exact, over and under estimates with signed and absolute magnitude', () => {
    const trials = makeTrials()
    trials[0].payload = enumerationRecord(config,seed,0,2)
    trials[1].payload = enumerationRecord(config,seed,1,-1)
    trials[2].payload = enumerationRecord(config,seed,2,0,true)
    const result = scoreEnumeration({config,randomSeed:seed,trials})
    expect(result.metrics).toMatchObject({correctTrialCount:22,includedTrialCount:24,overReportedTrialCount:1,underReportedTrialCount:1,overallAccuracy:22/24,meanAbsoluteError:3/24,signedMeanError:1/24})
    expect(result.qualityFlags.technicalExclusions).toBe(true)
    expect(result.metrics.byQuantity.reduce((sum,r)=>sum+r.included,0)).toBe(24)
    expect(result.metrics.meanObservedExposureMs).toBe(50)
  })
  it('preserves missing denominators and suppresses summaries with no usable observations', () => {
    const result = scoreEnumeration({config,randomSeed:seed,trials:makeTrials(true)})
    expect(result.qualityFlags.noIncludedRecords).toBe(true)
    expect(result.metrics).toMatchObject({overallAccuracy:null,signedMeanError:null,meanAbsoluteError:null,includedTrialCount:0,excludedTrialCount:25})
    expect(result.metrics.byQuantity.every(row=>row.included===0 && row.accuracy===null)).toBe(true)
  })
  it('counts a suspended display and premature input separately from clean estimates', () => {
    const trials = makeTrials()
    trials[0].payload = {...trials[0].payload, maskOnsetPerfMs:1750, responseStartedAtPerfMs:2750, confirmedAtPerfMs:2900, endedAtPerfMs:2900, sliderChanges:[{value:trials[0].payload.plan.targetValue, input:'keyboard', atPerfMs:2800}],
      timingFacts:{...trials[0].payload.timingFacts,stimulusMaxFrameGapMs:720}}
    trials[1].payload.prematureInputs = 1
    const result = scoreEnumeration({config,randomSeed:seed,trials})
    expect(result.metrics.includedTrialCount).toBe(23)
    expect(result.metrics.excludedTrialReasons[0]).toContain('frame_gap_spans_exposure')
    expect(result.metrics.excludedTrialReasons[1]).toContain('premature_input')
    expect(result.metrics.maxObservedExposureMs).toBe(750)
  })
  it('rejects forged targets, malformed slider histories, incomplete FINAL and changed calibration', () => {
    const trials = makeTrials()
    expect(() => scoreEnumeration({config,randomSeed:seed,trials:trials.slice(1)})).toThrow(CognitiveScoringInputError)
    expect(() => scoreEnumeration({config,randomSeed:seed,trials:trials.slice(1)})).toThrow('收到 24 轮')
    const original = trials[0].payload
    trials[0].payload = {...original,plan:{...original.plan,targetValue:original.plan.targetValue===5?6:5}}
    expect(() => scoreEnumeration({config,randomSeed:seed,trials})).toThrow(CognitiveScoringInputError)
    expect(() => scoreEnumeration({config,randomSeed:seed,trials})).toThrow('冻结数量序列')
    expect(enumerationTrialSchema.safeParse({...original,responseValue:0}).success).toBe(false)
    expect(enumerationTrialSchema.safeParse({...original,sliderChanges:[{atPerfMs:9,input:'keyboard',value:original.responseValue}]}).success).toBe(false)
    trials[0].payload = original
    trials[1].payload.display.viewingDistanceMm=260
    expect(() => scoreEnumeration({config,randomSeed:seed,trials})).toThrow('校准参数')
  })
})
