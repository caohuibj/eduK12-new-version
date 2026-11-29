import { describe, it, expect } from 'vitest'
import fixtures from '../../modules/cognitive/tasks/causalcontrols/fixtures/1.0.0-1.0.0.json'
import storyKeys from '../../modules/cognitive/tasks/causalcontrols/answer-key.json'
import { score } from '../../modules/cognitive/tasks/causalcontrols/scorer'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/causalcontrols/schema'
import { itemOrder } from '../../modules/cognitive/tasks/causalcontrols/protocol'
const original = fixtures.cases[0].input
const config = configSchema.parse(original.config)
const trials = original.trials.map((t) => ({ ...t, payload: trialSchema.parse(t.payload) }))
const randomSeed = original.randomSeed
describe('causalcontrols independent frozen goldens', () => {
  it('matches the independently worked mixed-response case and rejects missing rows', () => {
    expect(score({ config, trials, randomSeed })).toEqual(fixtures.cases[0].expected)
    expect(() => score({ config, trials: trials.slice(0, 1), randomSeed })).toThrow(
      'Expected 4 formal records, received 1',
    )
    expect(() => score({ config, trials: [trials[1], trials[0], ...trials.slice(2)], randomSeed })).toThrow(
      'Unexpected frozen story',
    )
  })
  it('preserves profile balance without duplicate materials', () => {
    for (const total of [4, 8, 12])
      for (const seed of ['a', 'b', 'c', 'd']) {
        const order = itemOrder('primary', total, seed)
        expect(new Set(order).size).toBe(total)
        for (let condition = 0; condition < 4; condition++)
          expect(order.filter((id) => (Number(id.slice(1)) - 1) % 4 === condition)).toHaveLength(total / 4)
      }
  })
  it('gives null for zero usable denominators and never counts interruptions as errors', () => {
    const result = score({
      config,
      randomSeed,
      trials: trials.map((t) => ({ ...t, payload: { ...t.payload, interrupted: true } })),
    })
    expect(result.qualityFlags.noValid).toBe(true)
    expect(result.metrics.interruptedCount).toBe(4)
    expect(result.metrics.comparisonAccuracy).toBeNull()
    expect(result.metrics.conclusionAccuracy).toBeNull()
  })
  it('separates missing evidence choices from incorrect answers and pins independent option positions', () => {
    expect(Object.values(storyKeys).every((a) => a.length === 2)).toBe(true)
    expect(new Set(Object.values(storyKeys).map((a) => a.join(','))).size).toBe(9)
    const onlyConclusions = trials.map((t) => ({
      ...t,
      payload: trialSchema.parse({ ...t.payload, answers: [null, 0], interrupted: false }),
    }))
    expect(score({ config, randomSeed, trials: onlyConclusions }).metrics).toMatchObject({
      comparisonCount: 0,
      comparisonAccuracy: null,
      conclusionCount: 4,
      conclusionCorrect: 2,
    })
  })
})
