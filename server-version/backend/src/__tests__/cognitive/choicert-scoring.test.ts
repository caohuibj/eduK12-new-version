import { describe, expect, it } from 'vitest'
import { buildCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { runAuthoritativeScorer } from '../../modules/cognitive/v2/authoritative-scorer'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { projectThreeLayerReport } from '../../modules/cognitive/v2/report'
import type { RegistryEntry } from '../../modules/cognitive/cognitive.types'
import { executionEntries } from '../../modules/cognitive/tasks/choicert/package'
import { participantPresentations } from '../../modules/cognitive/tasks/choicert/participant-presentation'
import { formalPlan, practicePlan, activeKeys } from '../../modules/cognitive/tasks/choicert/protocol'
import { score } from '../../modules/cognitive/tasks/choicert/scorer'
import { trialSchema, configSchema } from '../../modules/cognitive/tasks/choicert/schema'
import fixture from '../../modules/cognitive/tasks/choicert/fixtures/1.0.0-1.0.0.json'

const golden = fixture.cases[0]
const config = configSchema.parse(golden.input.config)
const randomSeed = golden.input.randomSeed
const fresh = () => golden.input.trials.map(record => ({trialIndex: record.trialIndex, payload: trialSchema.parse(record.payload)}))
const run = (trials = fresh()) => score({config, randomSeed, trials})
describe('二选／四选反应时独立计分与报告', () => {
  it('matches independently reconstructed stimuli, per-condition denominators and signed medians', () => {
    expect(run()).toEqual(golden.expected)
    const rows = fresh()
    for (const {payload} of rows) if (payload.condition === 4 && payload.answer) payload.answer.atMs = payload.targetAtMs + 250
    expect(run(rows).metrics.fourMinusTwoMs).toBe(-150)
    expect(() => run(rows.slice(1))).toThrow('正式记录数')
    rows[0].payload.foreperiodMs += rows[0].payload.foreperiodMs === 850 ? -1 : 1
    expect(() => run(rows)).toThrow('冻结序列')
  })
  it('balances each shape within every profile and uses a separate practice schedule', () => {
    const firstConditions = new Set()
    for (const total of [32,64,128]) for (const seed of ['A','B','C','D']) {
      const plan = formalPlan(seed,total), size = total / 4
      firstConditions.add(plan[0].condition)
      expect(plan[0].condition).toBe(plan[3*size].condition)
      expect(plan[size].condition).toBe(plan[2*size].condition)
      expect(plan[0].condition).not.toBe(plan[size].condition)
      for (let i=0; i<total; i+=size) {
        const block = plan.slice(i,i+size)
        for (const key of activeKeys(block[0].condition)) expect(block.filter(row => row.target === key)).toHaveLength(size/block[0].condition)
      }
      expect(practicePlan(seed,0)).not.toEqual(plan.slice(0,8))
      expect(practicePlan(seed,0)).not.toEqual(practicePlan(seed,1))
    }
    expect(firstConditions.size).toBe(2)
  })
  it('counts early, interrupted and delayed frames outside accuracy and keeps misses in the denominator', () => {
    const rows = fresh(), two = rows.filter(row => row.payload.condition === 2)
    two[2].payload.answer!.atMs = two[2].payload.targetAtMs + 149
    two[3].payload.premature = true
    two[4].payload.interrupted = true
    two[5].payload.fixationAtMs -= 81
    two[6].payload.answer!.atMs = two[6].payload.targetAtMs + 150
    const result = run(rows)
    expect(result.metrics).toMatchObject({ twoValid:12, twoCorrect:10, twoWrong:1, twoOmissions:1, twoAccuracy:10/12, twoMedianRtMs:400,
      prematureCount:2, interruptedCount:1, timingDeviationCount:1 })
    two[7].payload.fixationAtMs -= 81
    expect(run(rows).metrics).toMatchObject({ twoMedianRtMs:null, fourMedianRtMs:580, fourMinusTwoMs:null })
    expect(trialSchema.safeParse({...two[6].payload, answer:{key:'D',input:'keyboard',atMs:two[6].payload.targetAtMs+2000}}).success).toBe(false)
  })
  it('preserves single-device condition estimates and withholds a cross-device difference', () => {
    const rows = fresh()
    for (const {payload} of rows) if (payload.condition === 4 && payload.answer) payload.answer.input = 'touch'
    expect(run(rows).metrics).toMatchObject({ twoMedianRtMs:400, fourMedianRtMs:580, fourMinusTwoMs:null })
    const one = rows.find(row => row.payload.condition === 4 && row.payload.answer)!
    one.payload.answer!.input = 'keyboard'
    expect(run(rows).metrics).toMatchObject({ twoMedianRtMs:400, fourMedianRtMs:null, fourMinusTwoMs:null })
  })
  it('projects interpretable and invalid observations through the participant and professional layers', () => {
    const def = buildCognitiveV2TaskDefinition(executionEntries[0] as unknown as RegistryEntry<unknown,unknown>)
    const session = createSessionConfigSnapshot({definition:def,config,configVersion:'1.0.0',frozenAt:new Date('2026-01-01T00:00:00Z')})
    for (const interrupted of [false,true]) {
      const trials = fresh().map(({trialIndex,payload}) => createTrialEnvelope({
        trialIndex, payload:{...payload,interrupted}, phase:'test', startedAtPerfMs:trialIndex*4000, endedAtPerfMs:trialIndex*4000+2000,
      }))
      const scored = runAuthoritativeScorer({definition:def,session,trials,randomSeed})
      const report = projectThreeLayerReport({ ...fixture.identity, configVersion:'1.0.0',protocolSignature:session.protocolSignature,profile:'experience',
        participantPresentation:participantPresentations[0], definition:def.report, metricDefinitions:def.metrics, qualityDefinitions:def.quality, score:scored,metrics:scored.metrics })
      expect(report.reading?.professional?.construct).toContain('选择反应速度')
      if (interrupted) {
        expect(report.reading?.interpretation.state).toBe('withheld')
        expect([report.headline,report.user,report.detail,report.reading?.visuals]).toEqual([[],[],[],[]])
      } else {
        expect(report.reading?.visuals[0].points.map(point => point.value)).toEqual([400,580])
        expect(report.reading?.feedback.summary).toContain('答对 14')
        expect(report.reading?.professional?.metrics.find(m => m.key === 'fourMinusTwoMs')?.formatted).toBe('180 毫秒')
      }
    }
  })
})
