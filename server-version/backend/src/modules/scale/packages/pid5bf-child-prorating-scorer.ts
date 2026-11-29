import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

export const pidChildScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const scores = base.scores.map(score => {
    const count = score.key.startsWith('overall') ? 25 : 5
    const mean = score.key.endsWith('Mean')
    const rounded = score.value == null ? null : Math.round(score.value)
    return { ...score, value: rounded == null ? null : rounded / (mean ? count : 1),
      range: { min: 0, max: mean ? 3 : count * 3 } }
  })
  return { ...base, scores }
}
