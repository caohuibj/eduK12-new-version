import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  answerFor,
  formalItems,
  practiceItems,
  practiceRound,
  anchors,
  structure,
} from '../../modules/cognitive/tasks/orthographicposition/protocol'
import { score } from '../../modules/cognitive/tasks/orthographicposition/scorer'
import {
  trialSchema,
  type Trial,
  type Config,
} from '../../modules/cognitive/tasks/orthographicposition/schema'
import golden from '../../modules/cognitive/tasks/orthographicposition/fixtures/1.0.0-1.0.0.json'
const config: Config = { totalTrials: 8, report: { reportVersion: '3.0.0', referenceMode: 'none' } }
const randomSeed = 'visual-qa'
function rows() {
  return formalItems(randomSeed, 8).map((item, trialIndex) => ({
    trialIndex,
    payload: {
      itemId: item.id,
      choice: answerFor(item),
      responseMs: 500,
      input: 'keyboard',
      interrupted: false,
    } as Trial,
  }))
}
describe('汉字部件位置判断 frozen protocol', () => {
  it('replays the independent golden and keeps backend and browser geometry and answer keys in sync', () => {
    const g = golden.cases[0]
    expect(
      score({
        config,
        randomSeed: g.input.randomSeed,
        trials: g.input.trials.map((t) => ({ ...t, payload: trialSchema.parse(t.payload) })),
      }),
    ).toEqual(g.expected)
    const file = 'src/modules/cognitive/tasks/orthographicposition/protocol.ts'
    expect(readFileSync(resolve(file), 'utf8')).toBe(readFileSync(resolve('../frontend', file), 'utf8'))
    expect(practiceItems.map(answerFor)).toEqual([0, 1, 1, 0])
    expect(practiceRound(1)).not.toEqual(practiceItems)
  })
  it('balances the scheduled conditions and preserves response diversity independently for each legal profile', () => {
    for (const n of [8, 16, 24])
      for (const seed of ['a', 'B0', '学校']) {
        const items = formalItems(seed, n)
        expect(items).toEqual(formalItems(seed, n))
        expect(items).not.toEqual(formalItems(seed + '!', n))
        expect(new Set(items.map((x) => x.id)).size).toBe(n)
        expect(new Set(items.map((x) => x.partner)).size).toBe(n)
        for (const item of items) {
          expect(item.partner).toBeLessThan(24)
          expect(answerFor(item)).toBe(item.slot === anchors[item.anchor].slot ? 0 : 1)
        }
        for (let start = 0; start < n; start += 8) {
          const block = items.slice(start, start + 8)
          expect(new Set(block.map((x) => x.anchor)).size).toBe(8)
          for (const kind of ['horizontal', 'vertical'])
            for (const truth of [0, 1])
              expect(block.filter((x) => structure(x) === kind && answerFor(x) === truth)).toHaveLength(2)
        }
        expect(practiceItems.every((x) => x.partner >= 24)).toBe(true)
        expect(
          Object.values(anchors)
            .map((a) => a.glyph)
            .sort(),
        ).toEqual(['氵', '忄', '卩', '刂', '艹', '宀', '灬', '皿'].sort())
      }
  })
  it('separates an absent condition, zero performance and invalid sessions, without scoring elapsed time', () => {
    const trials = rows(),
      items = formalItems(randomSeed, 8)
    for (const [index, t] of trials.entries()) {
      if (answerFor(items[index]) === 1)
        Object.assign(t.payload, { choice: null, responseMs: null, input: null, interrupted: true })
      else t.payload.choice = 1
    }
    const r = score({ config, randomSeed, trials })
    expect(r.metrics).toMatchObject({
      validCount: 4,
      horizontalAccuracy: 0,
      verticalAccuracy: 0,
      illegalCount: 0,
      illegalAcceptanceRate: null,
    })
    expect(r.qualityFlags).toEqual({ noValid: false, incomplete: true, interrupted: true })
    expect(
      score({
        config,
        randomSeed,
        trials: trials.map((t) => ({ ...t, payload: { ...t.payload, responseMs: null } })),
      }),
    ).toEqual(r)
    const empty = trials.map((t) => ({
      ...t,
      payload: { ...t.payload, choice: null, responseMs: null, input: null, interrupted: false },
    }))
    expect(score({ config, randomSeed, trials: empty }).qualityFlags.noValid).toBe(true)
    expect(() => score({ config, randomSeed: 'other', trials })).toThrow('frozen schedule')
    expect(() => score({ config, randomSeed, trials: [...trials].reverse() })).toThrow('frozen schedule')
    expect(trialSchema.safeParse({ ...rows()[0].payload, correct: true }).success).toBe(false)
  })
})
