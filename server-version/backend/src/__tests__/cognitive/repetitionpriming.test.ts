import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  schedule,
  listFor,
  pairs,
  practiceStudy,
  practiceTest,
} from '../../modules/cognitive/tasks/repetitionpriming/protocol'
import { configSchema, trialSchema, type Trial } from '../../modules/cognitive/tasks/repetitionpriming/schema'
import { score } from '../../modules/cognitive/tasks/repetitionpriming/scorer'
import file from '../../modules/cognitive/tasks/repetitionpriming/fixtures/1.0.0-1.0.0.json'
const golden = file.cases[0]
const config = configSchema.parse(golden.input.config),
  randomSeed = golden.input.randomSeed
const rows = () =>
  golden.input.trials.map((t) => ({ trialIndex: t.trialIndex, payload: trialSchema.parse(t.payload) }))
const run = (trials: { trialIndex: number; payload: Trial }[]) => score({ config, randomSeed, trials })
describe('frozen repetition-priming contrast', () => {
  it('counterbalances every drawing across complementary lists at every profile, with no future names appearing as foils', () => {
    const path = 'src/modules/cognitive/tasks/repetitionpriming/protocol.ts'
    expect(readFileSync(resolve(path), 'utf8')).toBe(readFileSync(resolve('../frontend', path), 'utf8'))
    const names = new Set(pairs.flat().map((p) => p.name)),
      foils = pairs.flat().flatMap((p) => p.foils)
    expect(names.size).toBe(24)
    expect(foils.every((n) => !names.has(n))).toBe(true)
    expect([practiceTest, practiceStudy].every((p) => !names.has(p.name))).toBe(true)
    for (const n of [12, 24, 36]) {
      const a = schedule('a', n),
        b = schedule('b', n)
      expect(listFor('a')).not.toBe(listFor('b'))
      const studyA = new Set(a.slice(0, n / 3).map((t) => t.item.key)),
        studyB = new Set(b.slice(0, n / 3).map((t) => t.item.key))
      expect([...studyA].every((k) => !studyB.has(k))).toBe(true)
      const test = a.slice(n / 3)
      expect(new Set(test.map((t) => t.item.key)).size).toBe((n * 2) / 3)
      for (const c of [false, true]) {
        const rows = test.filter((t) => t.seen === c)
        expect(rows).toHaveLength(n / 3)
        for (let i = 0; i < 4; i++)
          expect(rows.filter((q) => q.options[i] === q.item.name)).toHaveLength(n / 12)
      }
      for (const q of test) expect(q.seen).toBe(studyA.has(q.item.key))
    }
  })
  it('reproduces the hand-marked fixture, supports negative differences, and treats explicitly unrecognized pictures as valid', () => {
    expect(run(rows())).toEqual(golden.expected)
    const reversed = rows(),
      items = schedule(randomSeed, 12)
    reversed.forEach((t, i) => {
      if (t.payload.stage === 'test')
        t.payload.choice = items[i].seen ? -1 : items[i].options.indexOf(items[i].item.name)
    })
    expect(run(reversed).metrics).toMatchObject({
      pairedCount: 4,
      seenAccuracy: 0,
      unseenAccuracy: 1,
      primingDifference: -100,
    })
  })
  it('removes the whole pair from the contrast on unusable exposure or missing response; zero pairs has no estimated difference', () => {
    const trials = rows()
    const p = trials[0].payload
    if (p.stage !== 'study') throw new Error()
    p.visibleMs = 1499
    expect(run(trials).metrics).toMatchObject({
      pairedCount: 3,
      exposureCount: 3,
      seenUsable: 3,
      unseenUsable: 4,
    })
    p.visibleMs = 1510
    p.maxGapMs = 181
    expect(run(trials).metrics.pairedCount).toBe(3)
    for (const t of trials)
      if (t.payload.stage === 'test') {
        t.payload.choice = null
        t.payload.interrupted = true
      }
    expect(run(trials)).toMatchObject({
      metrics: { pairedCount: 0, seenAccuracy: null, unseenAccuracy: null, primingDifference: null },
      qualityFlags: { noPairs: true, interrupted: true },
    })
  })
  it('rejects missing records, forged material order and impossible input', () => {
    expect(() => run([])).toThrow('Expected 12')
    const trials = rows()
    ;[trials[0].payload, trials[1].payload] = [trials[1].payload, trials[0].payload]
    expect(() => run(trials)).toThrow('Frozen stimulus')
    expect(trialSchema.safeParse({ stage: 'test', itemId: 'a', choice: 0, interrupted: true }).success).toBe(
      false,
    )
  })
})
