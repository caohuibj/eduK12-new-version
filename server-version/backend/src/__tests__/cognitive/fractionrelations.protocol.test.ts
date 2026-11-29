import { describe, expect, it } from 'vitest'
import golden from '../../modules/cognitive/tasks/fractionrelations/fixtures/1.0.0-1.0.0.json'
import { fractionRelation, fractionRelationsPlan, fractionRelationsPractice, structures, type FractionItem } from '../../modules/cognitive/tasks/fractionrelations/protocol'
import { configSchema, trialSchema } from '../../modules/cognitive/tasks/fractionrelations/schema'
import { scoreFractionRelations } from '../../modules/cognitive/tasks/fractionrelations/score'

function fresh() {
  const input = golden.cases[0].input
  return { randomSeed: input.randomSeed, config: configSchema.parse(input.config),
    trials: input.trials.map(t => ({ trialIndex: t.trialIndex, payload: trialSchema.parse(structuredClone(t.payload)) })) }
}
const key = (item: FractionItem) => [item.left.join('/'), item.right.join('/')].sort().join(':')
const compare = (q: FractionItem) => q.left[0] / q.left[1] - q.right[0] / q.right[1]

describe('fraction relations 1.0.0', () => {
  it('reproduces the independent trial masks, rational keys and hand-counted golden report', () => {
    expect(scoreFractionRelations(fresh())).toEqual(golden.cases[0].expected)
    expect(fractionRelation([3, 7], [6, 14])).toBe('equal')
    expect(fractionRelation([4, 9], [3, 5])).toBe('right')
  })
  it.each([10, 20, 30])('balances each ten-item block and matches component distances at N=%i', total => {
    for (const seed of ['fr-a', 'fr-b', 'fr-c']) {
      const plan = fractionRelationsPlan(seed, total)
      expect(new Set(plan.map(key)).size).toEqual(total)
      for (let start = 0; start < total; start += 10) {
        const block = plan.slice(start, start + 10)
        for (const s of structures) {
          const subset = block.filter(q => q.structure === s)
          expect(subset).toHaveLength(2)
          expect(subset.map(q => Math.sign(compare(q))).sort()).toEqual(s === 'equivalent' ? [0, 0] : [-1, 1])
        }
        for (const q of block.filter(q => q.structure === 'congruent')) {
          const partner = block.find(c => c.itemId === q.itemId.replace('congruent', 'incongruent'))!
          expect(Math.abs(compare(partner))).toBeCloseTo(Math.abs(compare(q)), 12)
        }
      }
    }
  })
  it('checks the mathematics of all thirty original items and fifteen distinct rehearsals', () => {
    const formal = fractionRelationsPlan('bank coverage', 30)
    const rehearsal = [0, 1, 2].flatMap(fractionRelationsPractice)
    const combined = [...formal, ...rehearsal]
    expect(new Set(combined.map(key)).size).toBe(combined.length)
    for (const q of combined) {
      const [a, b] = q.left, [c, d] = q.right
      expect(a > 0 && a < b && c > 0 && c < d).toBe(true)
      if (q.structure === 'equivalent') expect(a * d).toBe(c * b)
      else if (q.structure === 'sameNumerator') { expect(a).toBe(c); expect(b).not.toBe(d) }
      else if (q.structure === 'sameDenominator') { expect(b).toBe(d); expect(a).not.toBe(c) }
      else {
        expect(Math.sign(a - c)).toBe(Math.sign(b - d))
        expect(Math.sign(compare(q)) === Math.sign(a - c)).toBe(q.structure === 'congruent')
      }
    }
  })
  it('separates zero, unsupported conditions, skipped and interrupted trials', () => {
    const data = fresh()
    for (const r of data.trials) {
      r.payload.interrupted = false
      r.payload.answer = r.payload.itemId.startsWith('equivalent') ? null : 'equal'
    }
    const output = scoreFractionRelations(data)
    expect(output.metrics).toMatchObject({ plannedTrials: 10, validTrials: 10, magnitudeAccuracy: 0,
      equivalentValid: 2, equivalentAnswered: 0, equivalenceAccuracy: null, skippedTrials: 2 })
    expect(output.qualityFlags.incompleteCoverage).toBe(true)
    for (const r of data.trials) r.payload.interrupted = true
    const unusable = scoreFractionRelations(data)
    expect(unusable.metrics).toMatchObject({ validTrials: 0, magnitudeAccuracy: null, equivalenceAccuracy: null, skippedTrials: 0, interruptedTrials: 10 })
    expect(unusable.qualityFlags.noUsableResponses).toBe(true)
  })
  it('rejects alternate stimuli or orientations, missing seeds, reordered and partial submissions', () => {
    const data = fresh()
    expect(() => scoreFractionRelations({ ...data, randomSeed: undefined })).toThrow('session seed')
    expect(() => scoreFractionRelations({ ...data, trials: data.trials.slice(0, 9) })).toThrow('expects 10 trials')
    data.trials[0].trialIndex = 1
    expect(() => scoreFractionRelations(data)).toThrow('frozen material')
    data.trials[0].trialIndex = 0
    const first = data.trials[0].payload
    ;[first.left, first.right] = [first.right, first.left]
    expect(() => scoreFractionRelations(data)).toThrow('frozen material')
    expect(trialSchema.safeParse({ ...first, right: [0, 0] }).success).toBe(false)
  })
})
