import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

export const pqbcChildScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const points = base.itemScores.map(item => item.score)
  const scores = base.scores.map(score => {
    if (score.key === 'distress') return score
    const minimum = score.key === 'salient' ? 4 : 1
    return { ...score, value: score.value == null ? null : points.filter(value => value >= minimum).length,
      range: { min: 0, max: 21 } }
  })
  return { ...base, scores }
}
