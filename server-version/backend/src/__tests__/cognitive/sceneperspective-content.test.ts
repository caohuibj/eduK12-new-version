import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  answerFor,
  formalItems,
  practiceItems,
  practiceRound,
  cameraCoordinates,
  selfChoice,
  sides,
} from '../../modules/cognitive/tasks/sceneperspective/protocol'
import { score } from '../../modules/cognitive/tasks/sceneperspective/scorer'
import { trialSchema, type Trial, type Config } from '../../modules/cognitive/tasks/sceneperspective/schema'
import golden from '../../modules/cognitive/tasks/sceneperspective/fixtures/1.0.0-1.0.0.json'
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
describe('场景视角选择 frozen protocol', () => {
  it('replays the independent golden and keeps backend and browser geometry and answer keys in sync', () => {
    const g = golden.cases[0]
    expect(
      score({
        config,
        randomSeed: g.input.randomSeed,
        trials: g.input.trials.map((t) => ({ ...t, payload: trialSchema.parse(t.payload) })),
      }),
    ).toEqual(g.expected)
    const file = 'src/modules/cognitive/tasks/sceneperspective/protocol.ts'
    expect(readFileSync(resolve(file), 'utf8')).toBe(readFileSync(resolve('../frontend', file), 'utf8'))
    expect(practiceItems.map(answerFor)).toEqual([1, 2, 0])
    expect(practiceRound(1)).not.toEqual(practiceItems)
  })
  it('balances the scheduled conditions and preserves response diversity independently for each legal profile', () => {
    for (const n of [8, 16, 32])
      for (const seed of ['a', 'B0', '学校']) {
        const items = formalItems(seed, n)
        expect(items).toEqual(formalItems(seed, n))
        expect(items).not.toEqual(formalItems(seed + '!', n))
        expect(new Set(items.map((x) => x.id)).size).toBe(n)
        for (const side of sides) expect(items.filter((x) => x.target === side)).toHaveLength(n / 4)
        for (let pos = 0; pos < 4; pos++)
          expect(items.filter((x) => answerFor(x) === pos)).toHaveLength(n / 4)
        const cameras = { south: [0, -1], east: [1, 0], north: [0, 1], west: [-1, 0] } as const
        for (const item of items) {
          expect(new Set(item.options)).toEqual(new Set(sides))
          const image = new Set<string>()
          for (const side of sides) {
            const [cx, cz] = cameras[side]
            // Ground-plane dot products for unit gaze and camera-right axes, independent of the lookup.
            const coords = item.objects.map((o) => [o.kind, o.x * -cz + o.z * cx, o.x * -cx + o.z * -cz])
            for (const [j, o] of item.objects.entries()) {
              const [u, v] = cameraCoordinates(o, side)
              expect(u).toBeCloseTo(Number(coords[j][1]), 10)
              expect(v).toBeCloseTo(Number(coords[j][2]), 10)
            }
            image.add(JSON.stringify(coords))
          }
          expect(image.size).toBe(4)
          expect(item.options[selfChoice(item)]).toBe('south')
          const sortedX = item.objects.map((o) => o.x).sort((a, b) => a - b),
            sortedZ = item.objects.map((o) => o.z).sort((a, b) => a - b)
          expect(
            Math.min(
              sortedX[1] - sortedX[0],
              sortedX[2] - sortedX[1],
              sortedZ[1] - sortedZ[0],
              sortedZ[2] - sortedZ[1],
            ),
          ).toBeGreaterThan(1)
        }
      }
  })
  it('separates an absent condition, zero performance and invalid sessions, without scoring elapsed time', () => {
    const trials = rows(),
      items = formalItems(randomSeed, 8)
    for (const [index, t] of trials.entries()) {
      if (items[index].target !== 'south')
        Object.assign(t.payload, { choice: null, responseMs: null, input: null, interrupted: true })
      else t.payload.choice = (answerFor(items[index]) + 1) % 4
    }
    const r = score({ config, randomSeed, trials })
    expect(r.metrics).toMatchObject({
      validCount: 2,
      zeroAccuracy: 0,
      quarterAccuracy: null,
      oppositeAccuracy: null,
      selfChoiceRate: null,
      shiftedCount: 0,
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
