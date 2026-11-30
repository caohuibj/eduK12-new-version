import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  rankArea,
  screen,
  option,
  stimulusOf,
  type Program,
} from '../../modules/cognitive/block-activities/protocol'
import { blockScorer, configFor, trialSchema } from '../../modules/cognitive/block-activities/scoring'
import { summarize as budgets } from '../../modules/cognitive/tasks/revealedpreference/score'
import { summarize as sources } from '../../modules/cognitive/tasks/picturesource/score'
import { summarize as restudy } from '../../modules/cognitive/tasks/selectiverestudy/score'
import { makeWorld } from '../../modules/cognitive/tasks/dynamicworld/protocol'
import { score as score0 } from '../../modules/cognitive/tasks/recognitionconfidence/score'
import { material as material0 } from '../../modules/cognitive/tasks/recognitionconfidence/protocol'
import { score as score1 } from '../../modules/cognitive/tasks/delayedjudgment/score'
import { material as material1 } from '../../modules/cognitive/tasks/delayedjudgment/protocol'
import { score as score2 } from '../../modules/cognitive/tasks/selectiverestudy/score'
import { material as material2 } from '../../modules/cognitive/tasks/selectiverestudy/protocol'
import { score as score3 } from '../../modules/cognitive/tasks/revealedpreference/score'
import { material as material3 } from '../../modules/cognitive/tasks/revealedpreference/protocol'
import { score as score4 } from '../../modules/cognitive/tasks/effortdiscount/score'
import { material as material4 } from '../../modules/cognitive/tasks/effortdiscount/protocol'
import { score as score5 } from '../../modules/cognitive/tasks/dynamicworld/score'
import { material as material5 } from '../../modules/cognitive/tasks/dynamicworld/protocol'
import { score as score6 } from '../../modules/cognitive/tasks/picturesource/score'
import { material as material6 } from '../../modules/cognitive/tasks/picturesource/protocol'
const tasks = [
  { key: 'recognitionconfidence', score: score0, material: material0 },
  { key: 'delayedjudgment', score: score1, material: material1 },
  { key: 'selectiverestudy', score: score2, material: material2 },
  { key: 'revealedpreference', score: score3, material: material3 },
  { key: 'effortdiscount', score: score4, material: material4 },
  { key: 'dynamicworld', score: score5, material: material5 },
  { key: 'picturesource', score: score6, material: material6 },
]
for (const { key, score, material } of tasks) {
  const dir = resolve(process.cwd(), 'src/modules/cognitive/tasks', key)
  const fixture = JSON.parse(readFileSync(resolve(dir, 'fixtures/1.0.0-1.0.0.json'), 'utf8')).cases[0]
  const fresh = () => ({
    randomSeed: fixture.input.randomSeed as string,
    config: configFor(material).parse(fixture.input.config),
    trials: [{ trialIndex: 0, payload: trialSchema.parse(structuredClone(fixture.input.trials[0].payload)) }],
  })
  describe(key, () => {
    it('reproduces the independent fixed trace and expected measurements', () => {
      expect(score(fresh())).toEqual(fixture.expected)
    })
    it('rejects missing stages, forged visuals and nonmonotonic clocks', () => {
      const a = fresh()
      a.trials[0].payload.events.pop()
      expect(() => score(a)).toThrow()
      const b = fresh()
      b.trials[0].payload.events[0].stimulus = 'other'
      expect(() => score(b)).toThrow()
      const c = fresh()
      c.trials[0].payload.events[1].shown = 0
      expect(() => score(c)).toThrow()
    })
    it('retains the excluded block count and withholds measures after an interruption', () => {
      const d = fresh()
      d.trials[0].payload.events[0].interrupted = true
      expect(score(d)).toMatchObject({
        metrics: { validBlocks: 0, excludedBlocks: 1 },
        qualityFlags: { noValid: true, excluded: true },
      })
    })
  })
}
it('uses half credit for tied ranks and withholds sparse samples', () => {
  expect(rankArea([1, 1], [1, 1])).toBe(0.5)
  expect(rankArea([0, 0], [3, 3])).toBe(0)
  expect(rankArea([2, 3], [])).toBeNull()
})
it('counts strict reverse affordability along revealed-preference cycles', () => {
  const result = budgets([
    [
      { condition: 0, prices: [2, 1], budget: 4, selected: [2, 0] },
      { condition: 1, prices: [1, 2], budget: 4, selected: [0, 2] },
    ],
  ])
  expect(result.garpViolations).toBe(2)
  expect(result.repeatConsistency).toBeNull()
  expect(
    budgets([
      [
        { condition: 0, prices: [1, 1], budget: 6, selected: [0, 0] },
        { condition: 1, prices: [1, 1], budget: 6, selected: [2, 1] },
      ],
    ]).garpViolations,
  ).toBe(0)
})
it('keeps misses out of the conditional source denominator and includes forgotten sources', () => {
  const m = sources([
    [
      { old: true, yes: true, sourceCorrect: true },
      { old: true, yes: true, sourceCorrect: false },
      { old: true, yes: false, sourceCorrect: false },
      { old: false, yes: true, sourceCorrect: false },
    ],
  ])
  expect(m.sourceAccuracy).toBe(0.5)
  expect(m.hitRate).toBe(2 / 3)
  expect(m.falseAlarmRate).toBe(1)
})
it('does not attribute gains to self-selection when every selection timed out', () => {
  const row = { self: true, initial: 1, final: 2, items: 4, picks: 0, weakPicks: 0, repeats: 0, slots: 3 }
  expect(restudy([[row, { ...row, self: false, picks: 3 }]])).toMatchObject({
    selfGain: 0.25,
    gainDifference: null,
    picks: 0,
  })
})
it('keeps both reservoirs bounded and every target reachable within the allowed actions', () => {
  for (const seed of ['first', 'second', 'third', 'other'])
    for (let block = 0; block < 3; block++) {
      const w = makeWorld(seed, block, false),
        one = w.advance([3, 3], w.signA === 1 ? 'a+' : 'a-')
      expect(one[w.first]).toBe(4)
      expect(one[w.second]).toBe(3)
      const final = w.advance(one, w.signB === 1 ? 'b+' : 'b-')
      expect(final[w.second]).toBe(5)
    }
})

it('accepts a new document clock when resuming at a saved block boundary', () => {
  const prompt = screen('pick', '选一个词', [option('a', '书本')])
  function* sample(): Program<string> {
    return yield prompt
  }
  const score = blockScorer('material', sample, (blocks) => ({ picks: blocks.length }))
  const trials = [9000, 10].map((shown, i) => ({
    trialIndex: i,
    payload: {
      block: i,
      events: [
        {
          id: 'pick',
          stimulus: stimulusOf(prompt),
          value: 'a',
          shown,
          responded: shown + 80,
          ended: shown + 81,
          interrupted: false,
        },
      ],
    },
  }))
  expect(
    score({
      randomSeed: 'seed',
      config: {
        totalTrials: 2,
        stimulusSetVersion: 'material',
        report: { reportVersion: '3.0.0', referenceMode: 'none' },
      },
      trials,
    }).metrics.validBlocks,
  ).toBe(2)
})
