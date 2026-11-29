import { describe, it, expect } from 'vitest'
import fixtures from '../../modules/cognitive/tasks/beliefaccess/fixtures/1.0.0-1.0.0.json'
import { score } from '../../modules/cognitive/tasks/beliefaccess/scorer'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/beliefaccess/schema'
import { itemOrder, gradeConfig } from '../../modules/cognitive/tasks/beliefaccess/protocol'
const original = fixtures.cases[0].input
const config = configSchema.parse(original.config)
const trials = original.trials.map((t) => ({ ...t, payload: trialSchema.parse(t.payload) }))
const randomSeed = original.randomSeed
describe('beliefaccess independent frozen goldens', () => {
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
    for (const total of [4, 6, 8])
      for (const seed of ['a', 'b', 'c', 'd']) {
        for (const band of ['lower', 'upper'] as const) {
          const order = itemOrder(band, total, seed)
          expect(new Set(order).size).toBe(total)
          expect(order.filter((id) => Number(id.slice(1)) % 2 === 1)).toHaveLength(total / 2)
          expect(order.every((id) => id[0] === (band === 'lower' ? 'l' : 'h'))).toBe(true)
        }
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
    expect(result.metrics.controlledAccuracy).toBeNull()
    expect(result.metrics.accessAccuracy).toBeNull()
  })
  it('scores the upper-grade second-order stories using the upper bank and refuses lower-bank substitution', () => {
    const high = configSchema.parse({ ...gradeConfig('upper'), totalTrials: 4 })
    const rows = [
      ['h07', [0, 1, 0]],
      ['h04', [0, 1, 0]],
      ['h06', [2, 0, 0]],
      ['h05', [1, 0, 1]],
    ] as const
    const upper = rows.map(([itemId, answers], trialIndex) => ({
      trialIndex,
      payload: trialSchema.parse({ itemId, answers, interrupted: false }),
    }))
    expect(score({ config: high, randomSeed, trials: upper }).metrics).toMatchObject({
      controlledCorrect: 4,
      falseBeliefCorrect: 2,
      accessCorrect: 2,
    })
    expect(() => score({ config: high, randomSeed, trials })).toThrow('Unexpected frozen story')
    expect(configSchema.safeParse({ ...high, minimumGrade: 1 }).success).toBe(false)
    const failed = upper.map((t) => ({
      ...t,
      payload: trialSchema.parse({ ...t.payload, answers: [t.payload.answers[0], null, null] }),
    }))
    expect(score({ config: high, randomSeed, trials: failed }).metrics).toMatchObject({
      beliefAnswered: 4,
      controlledCount: 0,
      controlledAccuracy: null,
      controlFailedCount: 4,
    })
  })
})
