import { it, expect } from 'vitest'
import { classifyWords } from '../../modules/cognitive/tasks/semanticfluency/reviewed'
import { reviewedWordTotals } from '../../modules/cognitive/fluency-review.service'
import { scoreTrailmakingV1 } from '../../modules/cognitive/scoring/trailmaking.v1'
import { readFileSync } from 'node:fs'

it('preserves accurate, unknown, repeated, and interrupted words when an examiner reviews a term', () => {
  const round = {
    category: 'animals' as const,
    responses: ['水獭', '海马', '蚯蚓', '水豚', ' 水豚 '],
    interrupted: false,
    responseDurationMs: 1000,
  }
  const census = classifyWords([round, { ...round, responses: ['水豚'] }, { ...round, interrupted: true }])
  expect(census).toMatchObject({
    matched: 3,
    duplicates: 1,
    validRounds: 2,
    pending: [{ category: 'animals', word: '水豚', count: 2 }],
  })
  expect(reviewedWordTotals(census, [])).toEqual({ confirmed: 3, pending: 2, excluded: 0 })
  expect(reviewedWordTotals(census, [{ category: 'animals', word: '水豚', verdict: 'included' }])).toEqual({
    confirmed: 5,
    pending: 0,
    excluded: 0,
  })
  expect(() =>
    reviewedWordTotals(census, [{ category: 'fruits', word: '水豚', verdict: 'included' }]),
  ).toThrow()
})
it('keeps one timeout independent of interruption and legacy scoring', () => {
  const { input } = JSON.parse(
    readFileSync('src/modules/cognitive/tasks/trailmaking/fixtures/1.1.0-1.1.0.json', 'utf8'),
  ).cases[0]
  input.trials[0].payload.attempts = []
  input.trials[0].payload.timedOut = true
  expect(scoreTrailmakingV1(input, true).qualityFlags).toMatchObject({
    interpretable: true,
    timeLimitReached: true,
    interrupted: false,
  })
  input.trials[0].payload.timedOut = false
  expect(() => scoreTrailmakingV1(input, true)).toThrow('计时')
})

it('withholds an A/B comparison when either part lacks enough on-time observations', () => {
  const { input } = JSON.parse(
    readFileSync('src/modules/cognitive/tasks/trailmaking/fixtures/1.1.0-1.1.0.json', 'utf8'),
  ).cases[0]
  for (const trial of input.trials.slice(0, 2)) trial.payload.interrupted = true
  expect(scoreTrailmakingV1(input, true).metrics.setShiftCostMs).toBeNull()
  expect(scoreTrailmakingV1(input).metrics.setShiftCostMs).toEqual(expect.any(Number))
})
