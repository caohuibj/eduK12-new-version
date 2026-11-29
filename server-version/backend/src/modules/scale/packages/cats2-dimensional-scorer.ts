import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

export const cats2DimensionalScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const byItem = new Map(base.itemScores.map(item => [item.itemCode, item.score]))
  const reported = base.scores.find(score => score.key === 'events')?.value
  const scores = base.scores.map(score => {
    const dsm = score.key === 'dsm'
    const range = dsm ? { min: 0, max: 60 } : score.range
    if (score.key !== 'events' && !reported) return { ...score, range, value: null, status: 'not_calculable' as const }
    if (!dsm || score.value == null) return { ...score, range }
    // DSM items 9a-d, 10a-b and 15a-b each contribute their maximum once.
    let value = score.value
    for (const group of [[24,25,26,27], [28,29], [34,35]]) {
      const parts = group.map(i => byItem.get('q' + i)!)
      value -= parts.reduce((sum, part) => sum + part, 0) - Math.max(...parts)
    }
    return { ...score, value, range }
  })
  const missing = scores.some(score => score.status === 'not_calculable')
  return { scores, quality: missing ? { status: 'invalid', flags: ['score_not_calculable'] } : base.quality }
}
