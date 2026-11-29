import { describe, expect, it } from 'vitest'
import golden from '../../modules/cognitive/tasks/axcpt/fixtures/1.0.0-1.0.0.json'
import { plan, kind } from '../../modules/cognitive/tasks/axcpt/protocol'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/axcpt/schema'
import { score } from '../../modules/cognitive/tasks/axcpt/score'

function fresh() {
  const input = golden.cases[0].input
  return {
    config: configSchema.parse(input.config),
    randomSeed: input.randomSeed,
    trials: input.trials.map((t) => ({ trialIndex: t.trialIndex, payload: trialSchema.parse({ ...t.payload }) })),
  }
}
describe('axcpt frozen protocol', () => {
  it('replays the independently calculated schedule and exact hand-scored summary', () => {
    expect(score(fresh())).toEqual(golden.cases[0].expected)
  })
  it('preserves the balance of every independently shuffled block across all profiles', () => {
    for (const seed of ['first', 'second', 'third'])
      for (const n of [40, 80, 120]) {
        const rows = plan(seed, n)
        for (let i = 0; i < n; i += 20) {
          const block = rows.slice(i, i + 20)
          expect(['AX', 'AY', 'BX', 'BY'].map((type) => block.filter((row) => kind(row) === type).length)).toEqual([
            14, 2, 2, 2,
          ])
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
    bad.trials[0].payload.cue = bad.trials[0].payload.cue === 'A' ? 'D' : 'A'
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
  it('withholds only a sparse condition and excludes missed probes from forced-choice rate denominators', () => {
    const data = fresh()
    for (const t of data.trials) if (kind(t.payload) === 'BX') t.payload.interrupted = true
    const r = score(data)
    expect(r.metrics).toMatchObject({
      bxAnswered: 0,
      bxFalseAlarmRate: null,
      axHitRate: 26 / 27,
      ayErrorRate: 0.5,
      byErrorRate: 0,
      axOmissions: 1,
    })
    expect(r.qualityFlags.sparseConditions).toBe(true)
  })
})
