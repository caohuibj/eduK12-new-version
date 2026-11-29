import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

/** Each of the 15 pairwise votes contributes the rating of its chosen dimension. */
export const nasaTlxWeightedScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _key, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const values = new Map(answers.map(answer => [answer.itemCode, Number(answer.responseValue)]))
  const scores = base.scores.map(score => {
    if (score.key !== 'weighted') return score
    const range = { min: 0, max: 100 }
    if (score.value === null) return { ...score, range }
    let sum = 0
    for (let pair = 7; pair <= 21; pair += 1) {
      const dimension = values.get('q' + pair)
      const rating = values.get('q' + dimension)
      if (rating === undefined) throw new Error('NASA-TLX comparison does not identify a rated dimension')
      sum += rating
    }
    return { ...score, range, value: sum / 15 }
  })
  return { scores, quality: base.quality }
}
