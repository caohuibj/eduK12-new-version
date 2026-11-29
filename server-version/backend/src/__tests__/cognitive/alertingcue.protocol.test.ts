import { describe, expect, it } from 'vitest'
import golden from '../../modules/cognitive/tasks/alertingcue/fixtures/1.0.0-1.0.0.json'
import { plan, answer } from '../../modules/cognitive/tasks/alertingcue/protocol'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/alertingcue/schema'
import { score } from '../../modules/cognitive/tasks/alertingcue/score'

function fresh() {
  const input = golden.cases[0].input
  return {
    config: configSchema.parse(input.config),
    randomSeed: input.randomSeed,
    trials: input.trials.map((t) => ({ trialIndex: t.trialIndex, payload: trialSchema.parse({ ...t.payload }) })),
  }
}
describe('alertingcue frozen protocol', () => {
  it('replays the independently calculated schedule and exact hand-scored summary', () => {
    expect(score(fresh())).toEqual(golden.cases[0].expected)
  })
  it('preserves the balance of every independently shuffled block across all profiles', () => {
    for (const seed of ['first', 'second', 'third'])
      for (const n of [24, 48, 96]) {
        const rows = plan(seed, n)
        for (let i = 0; i < n; i += 24) {
          const block = rows.slice(i, i + 24)
          expect(new Set(block.map((t) => [t.warning, t.direction, t.fixMs, t.gapMs].join('/'))).size).toBe(24)
        }
      }
  })
  it('rejects a reordered stimulus, invalid phase clock and fabricated response', () => {
    const data = fresh()
    data.trials[0].trialIndex = 1
    expect(() => score(data)).toThrow()
    const row = fresh().trials[0].payload
    expect(trialSchema.safeParse({ ...row, targetOffMs: 0 }).success).toBe(false)
    expect(trialSchema.safeParse({ ...row, rtMs: null, choice: 1, input: 'keyboard' }).success).toBe(false)
    const bad = fresh()
    bad.trials[0].payload.warning = !bad.trials[0].payload.warning
    expect(() => score(bad)).toThrow()
  })
  it('separates missed, early, interrupted and prolonged presentations', () => {
    const d = fresh()
    for (const t of d.trials) t.payload.interrupted = true
    expect(score(d).qualityFlags.noUsableResponses).toBe(true)
    const data = fresh(),
      [x, y, z] = data.trials
    x.payload.interrupted = true
    y.payload.premature = true
    z.payload.targetOffMs += 140
    const r = score(data)
    expect(r.metrics).toMatchObject({ interruptedCount: 1, prematureCount: 1, timingExcluded: 1 })
  })
  it('withholds unpaired, chance-accuracy and mixed-device contrasts independently', () => {
    const mixed = fresh()
    mixed.trials[0].payload.input = 'touch'
    expect(score(mixed).metrics.alertingBenefitMs).toBeNull()
    const low = fresh()
    for (const t of low.trials) t.payload.choice = answer(t.payload) === 0 ? 1 : 0
    expect(score(low).qualityFlags.lowAccuracy).toBe(true)
    const sparse = fresh()
    for (const t of sparse.trials) if (t.payload.warning) t.payload.interrupted = true
    expect(score(sparse).metrics).toMatchObject({ matchedCells: 0, alertingBenefitMs: null })
  })
})
