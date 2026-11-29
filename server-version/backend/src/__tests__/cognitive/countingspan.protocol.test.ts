import { describe, expect, it } from 'vitest'
import fixture from '../../modules/cognitive/tasks/countingspan/fixtures/1.0.0-1.0.0.json'
import { countTargets, countingSpanPlan, countingSpanPractice } from '../../modules/cognitive/tasks/countingspan/protocol'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/countingspan/schema'
import { scoreCountingSpan } from '../../modules/cognitive/tasks/countingspan/score'
import { executionEntries } from '../../modules/cognitive/tasks/countingspan/package'

function fresh() {
  const c = fixture.cases[0].input
  return { config: configSchema.parse(c.config), randomSeed: c.randomSeed,
    trials: c.trials.map(t => ({ trialIndex: t.trialIndex, payload: trialSchema.parse(structuredClone(t.payload)) })) }
}
describe('counting span 1.0 authoritative scoring', () => {
  it('scores each true position independently and separates accurate memory for an incorrect original count', () => {
    const out = scoreCountingSpan(fresh())
    expect(out).toEqual(fixture.cases[0].expected)
    expect(out.metrics).toMatchObject({ countingAccuracy: 7 / 9, recallPositionAccuracy: 6 / 9,
      ownCountRecallAccuracy: 6 / 7, pairedAnswers: 7, countOmissions: 1, recallOmissions: 1 })
  })
  it.each([3, 6, 9])('balances lengths in each block and separates retries from the %i-set formal schedule', n => {
    const plan = countingSpanPlan('student', n)
    for (let i = 0; i < n; i += 3) {
      expect(plan.slice(i, i + 3).map(s => s.masks.length).sort()).toEqual([2, 3, 4])
    }
    expect(plan.flatMap(s => s.masks)).toHaveLength(n * 3)
    expect(plan.flatMap(s => s.masks).every(m => countTargets(m) >= 2 && countTargets(m) <= 7)).toBe(true)
    expect(countingSpanPractice('student', 0)).not.toEqual(countingSpanPractice('student', 1))
    expect(plan).toEqual(countingSpanPlan('student', n))
  })
  it('distinguishes missing responses from zero accuracy and preserves omitted positions', () => {
    const data = fresh()
    for (const { payload: t } of data.trials) {
      t.countAnswers = t.masks.map(countTargets)
      t.recallAnswers = t.masks.map(() => null)
    }
    const skipped = scoreCountingSpan(data)
    expect(skipped.metrics).toMatchObject({ countingAccuracy: 1, recallPositionAccuracy: null, recallAnswered: 0,
      ownCountRecallAccuracy: null, pairedAnswers: 0, recallOmissions: 9 })
    for (const { payload: t } of data.trials) {
      t.recallAnswers = t.masks.map(m => countTargets(m) === 7 ? 2 : 7)
    }
    expect(scoreCountingSpan(data).metrics).toMatchObject({ recallPositionAccuracy: 0, ownCountRecallAccuracy: 0, pairedAnswers: 9 })
    for (const { payload: t } of data.trials) { t.countAnswers.fill(null); t.recallAnswers.fill(null) }
    expect(scoreCountingSpan(data).qualityFlags.noUsableData).toBe(true)
  })
  it('excludes entire interrupted sets before calculating numerator, denominator, and omissions', () => {
    const data = fresh()
    data.trials[0].payload.interrupted = true
    const { metrics } = scoreCountingSpan(data)
    expect(metrics).toMatchObject({ validSets: 2, validPositions: 5, countOmissions: 0, recallOmissions: 0,
      countingAccuracy: 1, recallPositionAccuracy: 4 / 5, ownCountRecallAccuracy: 4 / 5 })
    for (const t of data.trials) t.payload.interrupted = true
    const result = scoreCountingSpan(data)
    expect(result.qualityFlags.noUsableData).toBe(true)
    expect(result.metrics.countingAccuracy).toBeNull()
    expect(result.metrics.validPositions).toBe(0)
  })
  it('rejects foreign plans, duplicate indices, truncated position arrays and invalid final sizes', () => {
    const data = fresh()
    expect(executionEntries[0].finalSubmission.maxTrials(data.config)).toBe(3)
    expect(() => scoreCountingSpan({ ...data, trials: data.trials.slice(1) })).toThrow('expects 3 sets')
    expect(() => scoreCountingSpan({ ...data, randomSeed: 'different' })).toThrow('frozen set')
    expect(() => scoreCountingSpan({ ...data, randomSeed: undefined })).toThrow('frozen session seed')
    data.trials[2].trialIndex = 1
    expect(() => scoreCountingSpan(data)).toThrow('frozen set')
    data.trials[2].trialIndex = 2
    data.trials[0].payload.recallAnswers.splice(1, 1)
    expect(() => scoreCountingSpan(data)).toThrow('one recall slot per screen')
  })
})
