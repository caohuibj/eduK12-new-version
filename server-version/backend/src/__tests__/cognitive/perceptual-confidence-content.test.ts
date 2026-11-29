import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { formalItems } from '../../modules/cognitive/tasks/perceptual-confidence/protocol'
import { score } from '../../modules/cognitive/tasks/perceptual-confidence/scorer'
import { trialSchema, type Trial, type Config } from '../../modules/cognitive/tasks/perceptual-confidence/schema'
import { executionEntries } from '../../modules/cognitive/tasks/perceptual-confidence/package'
import { participantPresentations } from '../../modules/cognitive/tasks/perceptual-confidence/participant-presentation'
import fixture from '../../modules/cognitive/tasks/perceptual-confidence/fixtures/1.0.0-1.0.0.json'

const cfg: Config = { totalTrials: 12, report: { reportVersion: '3.0.0', referenceMode: 'none' } }
const randomSeed = 'paired-cells'
function records() {
  return formalItems(randomSeed, cfg.totalTrials).map((item, trialIndex) => ({ trialIndex, payload: {
    stimulusId: item.stimulusId, choice: item.target, confidence: 3, exposureMs: 210, judgmentMs: 83, choiceInput: 'keyboard',
    confidenceMs: 97, confidenceInput: 'keyboard', interrupted: false,
  } as Trial }))
}
const run = (trials: ReturnType<typeof records>) => score({ config: cfg, randomSeed, trials })

describe('perceptual-confidence frozen measurement', () => {
  it('replays the independent 12-row golden and retains identical schedule sources in the separately built clients', () => {
    const golden = fixture.cases[0]
    expect(score({ config: cfg, randomSeed: golden.input.randomSeed,
      trials: golden.input.trials.map(t => ({ trialIndex: t.trialIndex, payload: trialSchema.parse(t.payload) })) })).toEqual(golden.expected)
    const backend = 'src/modules/cognitive/tasks/perceptual-confidence/protocol.ts'
    expect(readFileSync(resolve(backend), 'utf8')).toBe(readFileSync(resolve('../frontend', backend), 'utf8'))
    expect(executionEntries[0].profiles.research?.configPatch).toEqual({ totalTrials: 300 })
    expect(participantPresentations[0].reportReading?.version).toBe('3.0.0')
  })
  it('keeps completed judgments after skipped or interrupted confidence; excludes lost exposure and early interruptions', () => {
    const rows = records()
    const skipRating = { confidence: null, confidenceMs: null, confidenceInput: null }
    Object.assign(rows[0].payload, skipRating)
    Object.assign(rows[1].payload, skipRating, { interrupted: true })
    Object.assign(rows[2].payload, skipRating, { choice: null, choiceInput: null, judgmentMs: null, interrupted: true, exposureMs: null })
    rows[3].payload.exposureMs = 351
    rows[4].payload.choice = rows[4].payload.choice === 'left' ? 'right' : 'left'
    const result = run(rows)
    expect(result.metrics).toMatchObject({ judgedCount: 10, judgmentAccuracy: 9 / 10, pairedCount: 8, confidence3Count: 8,
      confidence3Correct: 7, confidence3Accuracy: 7 / 8, confidence1Count: 0, confidence1Correct: 0, confidence1Accuracy: null })
    expect(result.qualityFlags).toEqual({ noJudgments: false, timingDeviation: true, noPairs: false, incompletePairs: true, interrupted: true })
  })
  it('distinguishes zero correct, an empty bin, no pairs, and no usable judgments', () => {
    const rows = records()
    for (const { payload: r } of rows) r.choice = r.choice === 'left' ? 'right' : 'left'
    expect(run(rows).metrics).toMatchObject({ judgmentAccuracy: 0, confidence3Accuracy: 0, confidence2Accuracy: null })
    for (const { payload } of rows) Object.assign(payload, { confidence: null, confidenceMs: null, confidenceInput: null })
    expect(run(rows).qualityFlags).toMatchObject({ noPairs: true, noJudgments: false })
    for (const { payload } of rows) Object.assign(payload, { choice: null, choiceInput: null, judgmentMs: null })
    expect(run(rows).metrics).toMatchObject({ judgedCount: 0, judgmentAccuracy: null, pairedCount: 0, confidence3Accuracy: null })
    expect(run(rows).qualityFlags.noJudgments).toBe(true)
  })
  it('rejects an impossible rating or mismatched spellings, seed, row identity, order, number of records and claimed correctness', () => {
    const rows = records()
    expect(() => run(rows.slice(1))).toThrow('Expected 12 formal records')
    expect(() => run(rows.slice().reverse())).toThrow('frozen schedule')
    expect(() => score({ config: cfg, randomSeed: 'other-seed', trials: rows })).toThrow('frozen schedule')
    expect(() => score({ config: cfg, trials: rows })).toThrow('Missing frozen random seed')
    const raw = rows[0].payload
    for (const fields of [{ choice: null }, { confidence: 5 }, { confidenceMs: -1 }, { choiceInput: 'desktop' },
      { exposureMs: null }, { interrupted: true }, { correct: true }]) expect(trialSchema.safeParse({ ...raw, ...fields }).success).toBe(false)
  })
})
