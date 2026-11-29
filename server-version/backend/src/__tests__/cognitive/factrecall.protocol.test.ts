import { describe, it, expect } from 'vitest'
import fixture from '../../modules/cognitive/tasks/factrecall/fixtures/1.0.0-1.0.0.json'
import answers from '../../modules/cognitive/tasks/factrecall/answers.json'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/factrecall/schema'
import { factOrder, gradeConfig, normalizeAnswer } from '../../modules/cognitive/tasks/factrecall/protocol'
import { score } from '../../modules/cognitive/tasks/factrecall/scorer'
const raw = fixture.cases[0].input,
  config = configSchema.parse(raw.config),
  randomSeed = raw.randomSeed
const trials = raw.trials.map((t) => ({ ...t, payload: trialSchema.parse(t.payload) }))
describe('一般事实线索回忆', () => {
  it('matches the independent mixed score and separates mark and entry clocks', () => {
    expect(score({ config, trials, randomSeed })).toEqual(fixture.cases[0].expected)
    expect(() => score({ config, trials: [], randomSeed })).toThrow('Expected 4 formal records, received 0')
    expect(() => score({ config, trials: [trials[1], trials[0], ...trials.slice(2)], randomSeed })).toThrow(
      'Unexpected frozen recall prompt',
    )
  })
  it('keeps independent grade banks balanced and complete', () => {
    for (const b of ['lower', 'middle', 'upper'] as const)
      for (const n of [4, 8, 12]) {
        const ids = factOrder(b, n, '另一种子')
        expect(new Set(ids).size).toBe(n)
        for (const id of ids) expect(Object.keys(answers)).toContain(id)
        for (let c = 0; c < 4; c++)
          expect(ids.filter((id) => Math.floor((Number(id.slice(1)) - 1) / 3) === c)).toHaveLength(n / 4)
        expect(ids.every((i) => i[0] === b[0])).toBe(true)
      }
    expect(configSchema.safeParse({ ...gradeConfig('middle'), minimumGrade: 1 }).success).toBe(false)
  })
  it('accepts authored variants only; skips remain distinct from wrong and invalid', () => {
    expect(normalizeAnswer(' ４。')).toBe('4')
    expect(normalizeAnswer('不是四')).not.toBe('四')
    const skip = trials.map((t) => ({
      ...t,
      payload: trialSchema.parse({ ...t.payload, text: null, markedMs: null, interrupted: false }),
    }))
    expect(score({ config, randomSeed, trials: skip }).metrics).toMatchObject({
      validCount: 4,
      unansweredCount: 4,
      recallAccuracy: 0,
      answeredAccuracy: null,
      medianRecallMs: null,
    })
    const lost = skip.map((t) => ({ ...t, payload: { ...t.payload, interrupted: true } }))
    expect(score({ config, randomSeed, trials: lost }).metrics.recallAccuracy).toBeNull()
    expect(trialSchema.safeParse({ ...trials[0].payload, text: '。' }).success).toBe(false)
    expect(trialSchema.safeParse({ ...trials[0].payload, markedMs: 1600, elapsedMs: 1500 }).success).toBe(
      false,
    )
  })
})
