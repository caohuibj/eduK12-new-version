import { describe, expect, it } from 'vitest'
import fixture from '../../modules/cognitive/tasks/hierarchicalshift/fixtures/1.0.0-1.0.0.json'
import { score } from '../../modules/cognitive/tasks/hierarchicalshift/scorer'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/hierarchicalshift/schema'
const golden = fixture.cases[0],
  config = configSchema.parse(golden.input.config),
  randomSeed = golden.input.randomSeed
const fresh = () =>
  golden.input.trials.map((r) => ({ trialIndex: r.trialIndex, payload: trialSchema.parse(r.payload) }))
const run = (trials = fresh()) => score({ config, randomSeed, trials })
describe('层级目标转换独立计分', () => {
  it('matches hand-scored positive and negative direction effects', () =>
    expect(run()).toEqual(golden.expected))
  it('omits comparisons after an interrupted trial and flags mixed input only where needed', () => {
    const rows = fresh()
    rows[0].payload.interrupted = true
    const r = run(rows)
    expect(r.metrics.priorExcluded).toBe(1)
    expect(r.metrics.interruptions).toBe(1)
    const mixed = fresh()
    mixed[2].payload.input = 'touch'
    expect(
      [run(mixed).metrics.toGlobalCostMs, run(mixed).metrics.toLocalCostMs].filter((v) => v === null),
    ).toHaveLength(1)
  })
  it('withholds rates and costs when nobody answered, and rejects stimulus swaps', () => {
    const rows = fresh()
    for (const { payload: r } of rows) {
      r.rtMs = null
      r.choice = null
      r.input = null
      r.targetOffMs = r.targetOnMs + 2001
    }
    expect(run(rows)).toMatchObject({
      metrics: { omissions: 17, globalSwitchAccuracy: null, toLocalCostMs: null },
      qualityFlags: { noUsable: true },
    })
    rows[1].payload.itemId = rows[0].payload.itemId
    expect(() => run(rows)).toThrow('冻结顺序')
  })
})
