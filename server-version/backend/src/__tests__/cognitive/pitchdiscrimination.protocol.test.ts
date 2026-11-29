import { describe, expect, it } from 'vitest'
import golden from '../../modules/cognitive/tasks/pitchdiscrimination/fixtures/1.0.0-1.0.0.json'
import { pitchPlan, pitchPractice } from '../../modules/cognitive/tasks/pitchdiscrimination/protocol'
import { score } from '../../modules/cognitive/tasks/pitchdiscrimination/score'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/pitchdiscrimination/schema'

function fresh() {
  const { config, randomSeed, trials } = golden.cases[0].input
  return {
    config: configSchema.parse(config),
    randomSeed,
    trials: trials.map((r) => ({ trialIndex: r.trialIndex, payload: trialSchema.parse({ ...r.payload }) })),
  }
}
describe('pitchdiscrimination frozen protocol', () => {
  it('replays independently constructed frequencies, cell counts, misses and local denominators', () => {
    expect(score(fresh())).toEqual(golden.cases[0].expected)
  })
  it('assigns distinct balanced response orders on all three rehearsal attempts', () => {
    for (const seed of ['sample1', 'sample2', 'wave4', 'student']) {
      const orders = new Set<string>()
      for (let round = 0; round < 3; round++) {
        const items = pitchPractice(seed, round)
        expect(items).toEqual(pitchPractice(seed, round))
        const answers = items.map((q) => (q.firstHz > q.secondHz ? 0 : 1))
        expect(answers.filter((a) => a === 0)).toHaveLength(2)
        expect(answers.filter((a) => a === 1)).toHaveLength(2)
        orders.add(answers.join(''))
      }
      expect(orders.size).toBe(3)
    }
  })
  it('rejects unplayed answers, missing trials, reordered or substituted stimuli and practice', () => {
    const input = fresh(),
      first = input.trials[0].payload
    expect(() => trialSchema.parse({ ...first, answerIndex: 1, playback: 'unavailable', response: 'choice' })).toThrow()
    expect(() => score({ ...input, trials: input.trials.slice(1) })).toThrow()
    expect(() => score({ ...input, randomSeed: undefined })).toThrow()
    expect(() => score({ ...input, randomSeed: 'unrelated' })).toThrow()
    expect(() => score({ ...input, trials: input.trials.slice().reverse() })).toThrow()
    input.trials[0].payload.itemId = pitchPractice(input.randomSeed, 0)[0].itemId
    expect(() => score(input)).toThrow()
  })
  it('keeps an entirely unheard run unscored and preserves failure counts', () => {
    const input = fresh()
    for (const row of input.trials)
      Object.assign(row.payload, { playback: 'unavailable', answerIndex: null, response: 'none', interrupted: false })
    const { metrics, qualityFlags } = score(input)
    expect(metrics.playbackFailures).toBe(12)
    expect(qualityFlags.noUsableAnswers).toBe(true)
    for (const k of ['fineAccuracy', 'middleAccuracy', 'wideAccuracy']) expect(metrics[k]).toBeNull()
  })
  it('balances frequencies, side/order and difficulty across all three frozen profiles', () => {
    for (const total of [12, 24, 36])
      for (const seed of ['a', 'b', 'another-seed']) {
        const plan = pitchPlan(seed, total)
        expect(plan).toHaveLength(total)
        expect(new Set(plan.map((t) => t.itemId)).size).toBe(total)
        expect(pitchPlan(seed, total)).toEqual(plan)
        for (const [key, percent] of [
          ['fine', 2],
          ['middle', 5],
          ['wide', 12],
        ] as const) {
          const group = plan.filter((q) => q.level === key)
          expect(group).toHaveLength(total / 3)
          expect(group.filter((q) => q.firstHz > q.secondHz)).toHaveLength(total / 6)
          for (const q of group) {
            expect(Math.max(q.firstHz, q.secondHz) / Math.min(q.firstHz, q.secondHz)).toBeCloseTo(1 + percent / 100, 6)
            expect(q.toneMs).toBe(350)
            expect(q.gapMs).toBe(350)
          }
        }
      }
  })
  it('returns null for a level containing only uncertainty while keeping other levels interpretable', () => {
    const input = fresh()
    for (const row of input.trials)
      if (row.payload.itemId.includes('/fine/')) {
        Object.assign(row.payload, { playback: 'completed', response: 'unsure', answerIndex: null, interrupted: false })
      }
    const { metrics, qualityFlags } = score(input)
    expect(metrics.fineAccuracy).toBeNull()
    expect(metrics.fineValid).toBe(4)
    expect(metrics.wideAccuracy).toBe(1)
    expect(qualityFlags.fineSparse).toBe(true)
  })
})
