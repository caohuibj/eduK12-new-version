import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

export const esqCorcPlusScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  // The fourth response means 'don't know' on all three original forms.
  const substantive = answers.filter(answer => answer.responseValue !== 4)
  const base = scoreScale({ ...definition, scoring }, substantive)
  const scores = base.scores.map(score => {
    const n = score.key === 'care' ? 9 : 3
    return { ...score, range: { min: n, max: n * 3 } }
  })
  return { ...base, scores }
}
