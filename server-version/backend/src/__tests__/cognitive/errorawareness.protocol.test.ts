import { describe, it, expect } from 'vitest'
import fixture from '../../modules/cognitive/tasks/errorawareness/fixtures/1.0.0-1.0.0.json'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/errorawareness/schema'
import { score } from '../../modules/cognitive/tasks/errorawareness/score'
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
describe('errorawareness independent scoring', () => {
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
      const items = schedule('errorawareness', 'balanced', n)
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
          practice('errorawareness', 'balanced', i)
            .map((q) => q.center)
            .join(''),
        ),
      ).size,
    ).toBe(3)
  })
  it('retains correct opportunities if there are no errors and withholds unobserved comparisons', () => {
    const d = fresh()
    d.trials.forEach((t) => {
      t.payload.choice = t.payload.center
    })
    const m = score(d).metrics
    expect(m.errorCount).toBe(0)
    expect(m.detectionRate).toBeNull()
    expect(m.falseAlarmRate).toBe(8 / 32)
    d.trials.forEach((t) => {
      if (t.payload.rating) t.payload.rating.interrupted = true
    })
    expect(score(d)).toMatchObject({
      metrics: { missingJudgments: 32, detectionRate: null, falseAlarmRate: null },
      qualityFlags: { noUsableResponses: true },
    })
  })
  it('withholds a delayed rating prompt while retaining its actual direction response', () => {
    const d = fresh()
    const last = d.trials.at(-1)!.payload
    last.rating!.startMs += 500
    last.rating!.stopMs += 500
    expect(score(d).metrics).toMatchObject({ answeredCount: 32, missingJudgments: 1, ratedCorrect: 23 })
  })
  it('rejects a judgment before the primary response and unreported early timeouts', () => {
    const row = fresh().trials[0].payload,
      rating = row.rating!
    expect(trialSchema.safeParse({ ...row, rating: { ...rating, startMs: row.startMs } }).success).toBe(false)
    expect(trialSchema.safeParse({ ...row, rating: { ...rating, choice: null } }).success).toBe(false)
  })
})
