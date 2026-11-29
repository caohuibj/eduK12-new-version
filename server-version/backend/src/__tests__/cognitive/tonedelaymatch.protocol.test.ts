import { describe, expect, it } from 'vitest'
import golden from '../../modules/cognitive/tasks/tonedelaymatch/fixtures/1.0.0-1.0.0.json'
import { delayPlan, delayPractice } from '../../modules/cognitive/tasks/tonedelaymatch/protocol'
import { score } from '../../modules/cognitive/tasks/tonedelaymatch/score'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/tonedelaymatch/schema'

function fresh() {
  const { config, randomSeed, trials } = golden.cases[0].input
  return {
    config: configSchema.parse(config),
    randomSeed,
    trials: trials.map((r) => ({ trialIndex: r.trialIndex, payload: trialSchema.parse({ ...r.payload }) })),
  }
}
describe('tonedelaymatch frozen protocol', () => {
  it('replays independently constructed frequencies, cell counts, misses and local denominators', () => {
    expect(score(fresh())).toEqual(golden.cases[0].expected)
  })
  it('assigns distinct balanced response orders on all three rehearsal attempts', () => {
    for (const seed of ['sample1', 'sample2', 'wave4', 'student']) {
      const orders = new Set<string>()
      for (let round = 0; round < 3; round++) {
        const items = delayPractice(seed, round)
        expect(items).toEqual(delayPractice(seed, round))
        const answers = items.map((q) => (q.firstHz === q.secondHz ? 0 : 1))
        expect(answers.filter((a) => a === 0)).toHaveLength(2)
        expect(answers.filter((a) => a === 1)).toHaveLength(2)
        orders.add(answers.join(''))
        for (const condition of ['immediate', 'longDelay']) {
          const same = items.filter((q) => q.condition === condition && q.firstHz === q.secondHz)
          const different = items.filter((q) => q.condition === condition && q.firstHz !== q.secondHz)
          expect(same).toHaveLength(1)
          expect(different).toHaveLength(1)
        }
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
    input.trials[0].payload.itemId = delayPractice(input.randomSeed, 0)[0].itemId
    expect(() => score(input)).toThrow()
  })
  it('keeps an entirely unheard run unscored and preserves failure counts', () => {
    const input = fresh()
    for (const row of input.trials)
      Object.assign(row.payload, { playback: 'unavailable', answerIndex: null, response: 'none', interrupted: false })
    const { metrics, qualityFlags } = score(input)
    expect(metrics.playbackFailures).toBe(24)
    expect(qualityFlags.noUsableAnswers).toBe(true)
    for (const k of [
      'baselineAccuracy',
      'shortDelayHitRate',
      'shortDelayFalseAlarmRate',
      'longDelayHitRate',
      'longDelayFalseAlarmRate',
    ])
      expect(metrics[k]).toBeNull()
  })
  it('balances frequencies, side/order and difficulty across all three frozen profiles', () => {
    for (const total of [24, 48, 72])
      for (const seed of ['a', 'b', 'another-seed']) {
        const plan = delayPlan(seed, total)
        expect(plan).toHaveLength(total)
        expect(new Set(plan.map((t) => t.itemId)).size).toBe(total)
        expect(delayPlan(seed, total)).toEqual(plan)
        expect(plan.slice(0, total / 3).every((q) => q.condition === 'immediate')).toBe(true)
        for (const key of ['immediate', 'shortDelay', 'longDelay'] as const) {
          const group = plan.filter((q) => q.condition === key),
            same = group.filter((q) => q.firstHz === q.secondHz),
            different = group.filter((q) => q.firstHz !== q.secondHz)
          expect(same).toHaveLength(total / 6)
          expect(different).toHaveLength(total / 6)
          for (const k of ['firstHz', 'secondHz'] as const)
            expect(same.map((q) => q[k]).sort()).toEqual(different.map((q) => q[k]).sort())
          expect(different.filter((q) => q.firstHz > q.secondHz)).toHaveLength(total / 12)
          expect(
            group.every(
              (q) => q.toneMs === 300 && q.gapMs === { immediate: 250, shortDelay: 1500, longDelay: 4000 }[key],
            ),
          ).toBe(true)
        }
      }
  })
  it('withholds both delayed rates when immediate judgement accuracy or class coverage is weak', () => {
    for (const coverage of [false, true]) {
      const input = fresh()
      for (const row of input.trials) {
        if (!row.payload.itemId.includes('/immediate/')) continue
        const [, , first, second] = row.payload.itemId.split('/')
        if (coverage && first !== second) continue
        Object.assign(row.payload, {
          answerIndex: coverage ? null : Number(first === second),
          response: coverage ? 'unsure' : 'choice',
        })
      }
      const { metrics, qualityFlags } = score(input)
      expect(qualityFlags.baselineLimited).toBe(true)
      expect(metrics.shortDelayHitRate).toBeNull()
      expect(metrics.longDelayFalseAlarmRate).toBeNull()
      expect(metrics.shortDelayHits).toBe(3)
    }
  })
})
