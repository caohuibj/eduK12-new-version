import { describe, expect, it } from 'vitest'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { previewScaleRawScoreFeedback } from '../../modules/scale/raw-score-feedback-preview'
import { calculateScoreRanges, scoreScale } from '../../modules/scale/scale-scoring'

describe('ranges exposed by the research dictionary and report preview', () => {
  it.each([
    ['crafft21_adolescent_zh_cn_research', 'crafft', 0, 6],
    ['nasa_tlx_weighted_zh_cn_research', 'weighted', 0, 100],
    ['promis_ped_pain8a_v2_zh_cn_research', 'tscore', 34, 78],
    ['spane12_zh_cn_research', 'spane_b', -24, 24],
  ] as const)('uses the scored units for %s / %s', (key, metric, min, max) => {
    const version = key === 'spane12_zh_cn_research' ? '1.1.0' : '1.0.0'
    const source = getScaleInstrumentSource(key, version)!.executable!
    const range = { min, max }
    const actual = scoreScale(source.definition, source.goldenCases[0].answers)
    expect(actual.scores.find(score => score.key === metric)?.range).toEqual(range)
    expect(calculateScoreRanges(source.definition).get(metric)).toEqual(range)
    for (const value of [min, max]) {
      expect(previewScaleRawScoreFeedback(source.definition, { [metric]: value }).rawScores[metric]).toBe(value)
    }
    for (const value of [min - 1, max + 1]) {
      expect(() => previewScaleRawScoreFeedback(source.definition, { [metric]: value })).toThrow()
    }
  })
})
