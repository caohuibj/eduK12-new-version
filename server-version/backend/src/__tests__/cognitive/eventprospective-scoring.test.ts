import { describe, expect, it } from 'vitest'
import fixture from '../../modules/cognitive/tasks/eventprospective/fixtures/1.0.0-1.0.0.json'
import { score } from '../../modules/cognitive/tasks/eventprospective/scorer'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/eventprospective/schema'
const golden = fixture.cases[0],
  config = configSchema.parse(golden.input.config),
  randomSeed = golden.input.randomSeed
const fresh = () =>
  golden.input.trials.map((row) => ({ trialIndex: row.trialIndex, payload: trialSchema.parse(row.payload) }))
const run = (trials = fresh()) => score({ config, randomSeed, trials })
describe('事件线索前瞻记忆计分', () => {
  it('replays all cards and reproduces hand-scored hits, false alarms, cost, filler and rule recall', () => {
    expect(run()).toEqual(golden.expected)
    const rows = fresh(),
      first = rows[0].payload
    if (first.kind !== 'card') throw Error('expected card')
    first.id += '-other'
    expect(() => run(rows)).toThrow('冻结计划')
  })
  it('excludes interrupted retention from outcome rates and cost but keeps raw counts', () => {
    const rows = fresh(),
      first = rows[8].payload
    if (first.kind !== 'card' || !first.retention) throw Error('expected retention')
    first.retention.interrupted = true
    expect(run(rows)).toMatchObject({
      metrics: { hitRate: null, falseAlarmRate: null, costMs: null, hits: 3, falseAlarms: 1 },
      qualityFlags: { retentionInterrupted: true },
    })
  })
  it('withholds both rates if the participant completed baseline but skipped the entire intention phase', () => {
    const rows = fresh()
    for (const { payload } of rows.slice(8))
      if (payload.kind === 'card') {
        payload.action = null
        payload.input = null
      }
    expect(run(rows)).toMatchObject({
      metrics: { targets: 4, nontargets: 12, hitRate: null, falseAlarmRate: null },
      qualityFlags: { noUsable: true },
    })
  })
  it('requires the retention interval on its scheduled card and a separately completed probe', () => {
    for (const edit of ['interval', 'baseline', 'probe'] as const) {
      const rows = fresh(),
        first = rows[0].payload,
        after = rows[8].payload
      if (first.kind !== 'card' || after.kind !== 'card') throw Error('expected cards')
      if (edit === 'interval') after.retention = null
      if (edit === 'baseline') first.action = '特别键'
      if (edit === 'probe') rows[24].payload = first
      expect(() => run(rows)).toThrow()
    }
  })
  it('does not discard ordinary classification times when a special action uses the on-screen button', () => {
    const rows = fresh()
    const special = rows.find(row => row.payload.kind === 'card' && row.payload.action === '特别键')!.payload
    if (special.kind !== 'card') throw Error('expected card')
    special.input = 'button'
    expect(run(rows).metrics.costMs).toBe(150)
  })
  it('withholds signed cost for mixed input and distinguishes an interrupted probe from incorrect recall', () => {
    const rows = fresh(),
      first = rows[0].payload
    if (first.kind !== 'card') throw Error('expected card')
    first.input = 'button'
    rows[24].payload = { kind: 'probe', badge: null, action: null, interrupted: true }
    expect(run(rows)).toMatchObject({
      metrics: { hitRate: 0.75, costMs: null, remembered: null },
      qualityFlags: { instructionNotConfirmed: true, interrupted: true },
    })
  })
})
