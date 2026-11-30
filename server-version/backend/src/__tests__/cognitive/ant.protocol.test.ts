import { describe, expect, it } from 'vitest'
import fixture from '../../modules/cognitive/tasks/ant/fixtures/2.0.0-2.0.0.json'
import { formalPlan } from '../../modules/cognitive/tasks/ant/protocol'
import { antConfigSchema, antTrialSchema } from '../../modules/cognitive/tasks/ant/schema'
import { scoreAnt } from '../../modules/cognitive/tasks/ant/score'
import { executionEntries } from '../../modules/cognitive/tasks/ant/package'

function golden() {
  const data = fixture.cases[0].input
  return {
    config: antConfigSchema.parse(data.config), randomSeed: data.randomSeed,
    trials: data.trials.map(t => ({ trialIndex: t.trialIndex, payload: antTrialSchema.parse(structuredClone(t.payload)) })),
  }
}
describe('ANT authoritative protocol and signed contrasts', () => {
  it('recovers the independent historical sequence and hand-calculated marginal means', () => {
    expect(scoreAnt(golden())).toEqual(fixture.cases[0].expected)
  })
  it.each([48, 96, 288])('balances each of 48 factorial cells within every block for N=%s', total => {
    const plan = formalPlan('ant-school', total)
    const length = total === 48 ? 48 : 96
    for (let i = 0; i < total; i += length) {
      const counts = new Map<string, number>()
      for (const { cue, location, direction, flanker, preCueMs } of plan.slice(i, i + length)) {
        expect(preCueMs).toBeGreaterThanOrEqual(400)
        expect(preCueMs).toBeLessThan(1600)
        const key = [cue, location, direction, flanker].join('/')
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
      expect(counts.size).toBe(48)
      expect([...new Set(counts.values())]).toEqual([length / 48])
    }
  })
  it('rejects an unbound seed, changed conditions, duplicate index and an incorrect FINAL count', () => {
    const data = golden()
    expect(() => scoreAnt({ ...data, randomSeed: undefined })).toThrow('frozen session seed')
    expect(() => scoreAnt({ ...data, randomSeed: 'another' })).toThrow('frozen plan')
    expect(() => scoreAnt({ ...data, trials: data.trials.slice(1) })).toThrow('got 47')
    data.trials[2].trialIndex = 1
    expect(() => scoreAnt(data)).toThrow('frozen plan')
    expect(executionEntries[0].finalSubmission.maxTrials(data.config)).toBe(48)
  })
  it('withholds only comparisons whose condition has insufficient usable records', () => {
    const data = golden()
    for (const { payload: t } of data.trials) if (t.cue === 'spatial_valid') t.interrupted = true
    const result = scoreAnt(data)
    expect(result.metrics.orientingMeanRtDifferenceMs).toBeNull()
    expect(result.qualityFlags.orientingUnavailable).toBe(true)
    expect(result.metrics.spatial_validAccuracy).toBeNull()
    expect(result.metrics.validTrials).toBe(36)
    expect(result.metrics.alertingMeanRtDifferenceMs).toBe(40)
    expect(result.metrics.conflictMeanRtDifferenceMs).toBe(60)
  })
  it('separates zero correct, missing valid accuracy, and an unestimable difference', () => {
    const data = golden()
    const wrong = (direction: 'left' | 'right') => direction === 'left' ? 'right' : 'left'
    for (const { payload: t } of data.trials) if (t.cue === 'spatial_valid') t.answer!.direction = wrong(t.direction)
    let result = scoreAnt(data)
    expect(result.metrics).toMatchObject({
      spatial_validAccuracy: 0, spatial_validValidCount: 12, spatial_validCorrectCount: 0,
      spatial_validCorrectMeanRtMs: null, orientingMeanRtDifferenceMs: null,
      alertingMeanRtDifferenceMs: 40, conflictMeanRtDifferenceMs: 60,
    })
    for (const { payload: t } of data.trials) t.answer!.direction = wrong(t.direction)
    result = scoreAnt(data)
    expect(result.metrics).toMatchObject({ accuracy: 0, validTrials: 48, conflictMeanRtDifferenceMs: null })
    for (const { payload: t } of data.trials) t.interrupted = true
    result = scoreAnt(data)
    expect(result.metrics).toMatchObject({ accuracy: null, validTrials: 0, spatial_validAccuracy: null })
    expect(result.qualityFlags.noUsableTrials).toBe(true)
  })
  it('includes an eligible omission in condition accuracy but excludes it from correct-time means', () => {
    const data = golden()
    const first = data.trials[0].payload
    first.answer = null
    first.targetOffMs = first.targetOnMs + 1700
    const result = scoreAnt(data)
    expect(result.metrics.accuracy).toBe(47 / 48)
    expect(result.metrics.noneAccuracy).toBe(11 / 12)
    expect(result.metrics.noneCorrectCount).toBe(11)
    expect(result.metrics.omissions).toBe(1)
    expect(result.metrics.noneCorrectMeanRtMs).toBe((12 * 460 - 440) / 11)
  })
  it('keeps signed negative differences and excludes contaminated timings', () => {
    const data = golden()
    for (const { payload: t } of data.trials) if (t.cue === 'central') {
      t.answer!.atMs -= 100
      t.targetOffMs -= 100
    }
    expect(scoreAnt(data).metrics.orientingMeanRtDifferenceMs).toBe(-80)
    data.trials[0].payload.endMs += 51
    data.trials[1].payload.premature = true
    data.trials[2].payload.answer!.atMs = data.trials[2].payload.targetOnMs + 149
    data.trials[2].payload.targetOffMs = data.trials[2].payload.answer!.atMs
    const result = scoreAnt(data)
    expect(result.metrics).toMatchObject({ timingDeviations: 1, prematureCount: 2, validTrials: 45 })
  })
  it('refuses combined input latencies, globally low accuracy and impossible response stamps', () => {
    const data = golden()
    data.trials[0].payload.answer!.input = 'touch'
    let result = scoreAnt(data)
    expect(result.metrics.accuracy).toBe(1)
    expect(result.metrics.orientingMeanRtDifferenceMs).toBeNull()
    expect(result.metrics.centralCorrectMeanRtMs).toBeNull()
    expect(result.qualityFlags.mixedInput).toBe(true)
    for (const { payload: t } of data.trials) { t.answer!.input = 'keyboard'; t.answer!.direction = 'left' }
    result = scoreAnt(data)
    expect(result.qualityFlags.lowAccuracy).toBe(true)
    expect(result.metrics.conflictMeanRtDifferenceMs).toBeNull()
    data.trials[0].payload.answer!.atMs = data.trials[0].payload.targetOffMs + 1
    expect(() => scoreAnt(data)).toThrow('visible target window')
  })
})
