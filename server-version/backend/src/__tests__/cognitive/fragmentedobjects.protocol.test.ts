import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import golden from '../../modules/cognitive/tasks/fragmentedobjects/fixtures/1.0.0-1.0.0.json'
import { formalItems, matchesName, practice } from '../../modules/cognitive/tasks/fragmentedobjects/protocol'
import { score } from '../../modules/cognitive/tasks/fragmentedobjects/scorer'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/fragmentedobjects/schema'
const input = () => {
  const raw = golden.cases[0].input
  return {
    ...raw,
    config: configSchema.parse(raw.config),
    trials: raw.trials.map((t) => ({ ...t, payload: trialSchema.parse(t.payload) })),
  }
}
describe('不完整物体辨认冻结协议', () => {
  it('replays the hand-scored first recognition distribution and distinct whole naming baseline', () => {
    expect(score(input())).toEqual(golden.cases[0].expected)
    expect(matchesName('x05', '一把剪子')).toBe(true)
    expect(matchesName('x05', '刀')).toBe(false)
    const file = 'src/modules/cognitive/tasks/fragmentedobjects/protocol.ts'
    expect(readFileSync(resolve(file), 'utf8')).toBe(readFileSync(resolve('../frontend', file), 'utf8'))
  })
  it('gives every profile independent materials and rotates each picture through both conditions', () => {
    const used = new Map<string, Set<string>>()
    for (const total of [6, 12, 18])
      for (let i = 0; i < 30; i++) {
        const rows = formalItems('sample-' + i, total)
        expect(rows).toEqual(formalItems('sample-' + i, total))
        expect(new Set(rows.map((x) => x.id)).size).toBe(total)
        expect(rows.filter((x) => x.condition === 'whole')).toHaveLength(total / 3)
        expect(rows.slice(0, (total * 2) / 3).every((x) => x.condition === 'fragment')).toBe(true)
        for (const x of rows) {
          expect(practice.some((p) => p.id === x.id)).toBe(false)
          if (!used.has(x.id)) used.set(x.id, new Set())
          used.get(x.id)!.add(x.condition)
        }
      }
    expect(used.size).toBe(18)
    for (const v of used.values()) expect(v.size).toBe(2)
  })
  it('separates unanswered from failure after full reveal and leaves undefined denominators null', () => {
    const data = input()
    data.trials.forEach((t) => {
      t.payload.attempts = []
      t.payload.status = 'skipped'
    })
    expect(score(data)).toMatchObject({
      metrics: { fragmentCount: 0, unrecognizedCount: 0, medianFirstLevel: null, wholeAccuracy: null },
      qualityFlags: { noValid: true, missingBaseline: true },
    })
    data.trials[0].payload = {
      ...data.trials[0].payload,
      status: 'completed',
      attempts: [null, null, null, null],
    }
    expect(score(data)).toMatchObject({
      metrics: { validCount: 1, unrecognizedCount: 1, medianFirstLevel: null },
    })
  })
  it('rejects identity changes, phantom later levels, truncated responses, and varying transcription modes', () => {
    for (const change of [
      (d: ReturnType<typeof input>) => {
        d.trials[0].payload.itemId = 'x02'
      },
      (d: ReturnType<typeof input>) => {
        d.trials[0].payload.attempts = ['梳子', null]
      },
      (d: ReturnType<typeof input>) => {
        d.trials[0].payload.attempts = [null]
      },
      (d: ReturnType<typeof input>) => {
        d.trials[4].payload.attempts = [null, '伞']
      },
      (d: ReturnType<typeof input>) => {
        d.trials[0].payload.entryMode = 'self'
      },
    ]) {
      const d = input()
      change(d)
      expect(() => score(d)).toThrow()
    }
  })
})
