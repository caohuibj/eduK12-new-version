import { describe, it, expect } from 'vitest'
import fixture from '../../modules/cognitive/tasks/posterroradjustment/fixtures/1.0.0-1.0.0.json'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/posterroradjustment/schema'
import { score } from '../../modules/cognitive/tasks/posterroradjustment/score'
import { schedule, practice } from '../../modules/cognitive/error-monitoring/protocol'
function fresh() {
  const i = fixture.cases[0].input
  return {
    config: configSchema.parse(i.config),
    randomSeed: i.randomSeed,
    trials: i.trials.map((t) => ({
      trialIndex: t.trialIndex,
      payload: trialSchema.parse(structuredClone(t.payload)),
    })),
  }
}
describe('posterroradjustment independent scoring', () => {
  it('reproduces the exact golden metrics and quality', () => {
    expect(score(fresh())).toEqual(fixture.cases[0].expected)
  })
  it('rejects replay with a different frozen target and out-of-order clock', () => {
    const x = fresh()
    x.trials[2].payload.congruent = !x.trials[2].payload.congruent
    expect(() => score(x)).toThrow()
    const y = fresh()
    y.trials[4].payload.startMs = 0
    expect(() => score(y)).toThrow()
  })
  it('balances every 32-item block and separates practice retries', () => {
    for (const n of [32, 96, 192]) {
      const items = schedule('posterroradjustment', 'balanced', n)
      for (let start = 0; start < n; start += 32) {
        const group = items.slice(start, start + 32)
        for (const center of [0, 1])
          for (const congruent of [true, false])
            expect(group.filter((x) => x.center === center && x.congruent === congruent)).toHaveLength(8)
      }
    }
    expect(
      new Set(
        [0, 1, 2].map((i) =>
          practice('posterroradjustment', 'balanced', i)
            .map((q) => q.center)
            .join(''),
        ),
      ).size,
    ).toBe(3)
  })
  it('separates a ceiling performance from zero post-error change', () => {
    const d = fresh()
    d.trials.forEach((t) => {
      t.payload.choice = t.payload.center
    })
    expect(score(d)).toMatchObject({
      metrics: {
        errorCount: 0,
        accuracyPairs: 0,
        speedPairs: 0,
        rtDifferenceMs: null,
        accuracyDifference: null,
      },
    })
  })
  it('excludes post-error transitions after a pause, interruption, or an input switch', () => {
    const d = fresh()
    for (const [i, t] of d.trials.entries()) t.payload.startMs += i * 1000
    expect(score(d).metrics.eligiblePostErrors).toBe(0)
    const x = fresh()
    x.trials.forEach((t, i) => {
      if (i % 4 === 3) t.payload.input = 'touch'
    })
    expect(score(x).metrics.speedPairs).toBe(0)
    const y = fresh()
    y.trials.forEach((t) => {
      t.payload.interrupted = true
    })
    expect(score(y)).toMatchObject({
      metrics: { excludedCount: 32, rtDifferenceMs: null },
      qualityFlags: { noUsableResponses: true },
    })
  })
})
