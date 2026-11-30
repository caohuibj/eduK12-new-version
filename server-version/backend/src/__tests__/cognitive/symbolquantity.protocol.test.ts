import { describe, expect, it } from 'vitest'
import fixture from '../../modules/cognitive/tasks/symbolquantity/fixtures/1.0.0-1.0.0.json'
import { symbolQuantityPlan, symbolQuantityPractice } from '../../modules/cognitive/tasks/symbolquantity/protocol'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/symbolquantity/schema'
import { scoreSymbolQuantity } from '../../modules/cognitive/tasks/symbolquantity/score'

function fresh() {
  const c = fixture.cases[0].input
  return { config: configSchema.parse(c.config), randomSeed: c.randomSeed,
    trials: c.trials.map(t => ({ trialIndex: t.trialIndex, payload: trialSchema.parse(structuredClone(t.payload)) })) }
}
const directions = ['numberToDots', 'dotsToNumber'] as const
const bitCount = (value: number) => value.toString(2).split('1').length - 1

describe('symbol–quantity mapping 1.0.0', () => {
  it('reproduces independently frozen item masks, choice positions and directional denominators', () => {
    const result = scoreSymbolQuantity(fresh())
    expect(result).toEqual(fixture.cases[0].expected)
    expect(result.metrics).toMatchObject({ numberToDotsAccuracy: 4 / 7, dotsToNumberAccuracy: 5 / 8,
      numberToDotsAnswered: 6, dotsToNumberAnswered: 6, skippedTrials: 3, interruptedTrials: 1 })
  })
  it.each([16, 32, 48])('matches visible numerosity and balances targets and display variants at N=%i', total => {
    for (const seed of ['a', 'd', 'school']) {
      const plan = symbolQuantityPlan(seed, total)
      expect(plan).toHaveLength(total)
      for (let i = 0; i < total; i += 16) {
        const block = plan.slice(i, i + 16)
        for (const direction of directions) {
          const subset = block.filter(q => q.direction === direction)
          expect(subset.map(q => q.target).sort()).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
          expect(subset.filter(q => q.ink === 'equalArea')).toHaveLength(4)
          const positions = [0, 0, 0]
          for (const item of subset) {
            expect(new Set(item.options).size).toBe(3)
            expect(item.options.every(n => n >= 2 && n <= 9)).toBe(true)
            expect(item.masks.every(mask => mask > 0 && mask < 65536)).toBe(true)
            const shown = item.masks.map(bitCount)
            expect(shown).toEqual(direction === 'numberToDots' ? item.options : [item.target])
            positions[item.options.indexOf(item.target)]++
          }
          expect(positions.sort()).toEqual([2, 3, 3])
        }
      }
    }
  })
  it('isolates both directions of practice from formal and retains all alternatives after retry', () => {
    const plan = symbolQuantityPlan('student', 16)
    const rounds = [0, 1, 2].map(r => symbolQuantityPractice('student', r))
    for (const round of rounds) {
      expect(directions.map(d => round.filter(q => q.direction === d).length)).toEqual([2, 2])
      expect(round.every(q => q.itemId.startsWith('practice:'))).toBe(true)
      expect(round.some(q => plan.some(f => f.itemId === q.itemId))).toBe(false)
    }
    expect(rounds[0]).not.toEqual(rounds[1])
  })
  it('distinguishes zero accuracy from no estimable rate even if the other direction is valid', () => {
    const data = fresh()
    const plan = symbolQuantityPlan(data.randomSeed, 16)
    for (const [i, row] of data.trials.entries()) {
      const q = plan[i]
      row.payload.interrupted = false
      row.payload.answerIndex = q.direction === 'numberToDots' ? null : (q.options.indexOf(q.target) + 1) % 3
    }
    const result = scoreSymbolQuantity(data)
    expect(result.metrics).toMatchObject({ numberToDotsAccuracy: null, numberToDotsValid: 8,
      dotsToNumberAccuracy: 0, dotsToNumberAnswered: 8, skippedTrials: 8 })
    expect(result.qualityFlags).toMatchObject({ noUsableAnswers: false, sparseNumberToDots: true })
    for (const row of data.trials) row.payload.interrupted = true
    const interrupted = scoreSymbolQuantity(data)
    expect(interrupted.metrics).toMatchObject({ numberToDotsAccuracy: null, dotsToNumberAccuracy: null, skippedTrials: 0, interruptedTrials: 16 })
    expect(interrupted.qualityFlags.noUsableAnswers).toBe(true)
  })
  it('rejects an altered position, seed, material or total and bounds the selected index', () => {
    const data = fresh()
    expect(() => scoreSymbolQuantity({ ...data, randomSeed: undefined })).toThrow('frozen seed')
    expect(() => scoreSymbolQuantity({ ...data, randomSeed: 'another' })).toThrow('frozen plan')
    expect(() => scoreSymbolQuantity({ ...data, trials: data.trials.slice(1) })).toThrow('16 records')
    data.trials[0].trialIndex = 1
    expect(() => scoreSymbolQuantity(data)).toThrow('frozen plan')
    data.trials[0].trialIndex = 0
    const row = data.trials[0].payload
    row.itemId += '-different'
    expect(() => scoreSymbolQuantity(data)).toThrow('frozen plan')
    expect(trialSchema.safeParse({ ...row, answerIndex: 3 }).success).toBe(false)
  })
})
