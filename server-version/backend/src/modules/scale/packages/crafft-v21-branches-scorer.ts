import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

export const crafft21Scorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const byItem = new Map(answers.map(a => [a.itemCode, a.responseValue]))
  const days = ['q1', 'q2', 'q3'].map(code => byItem.get(code))
  const car = byItem.get('q4')
  const follow = ['q5', 'q6', 'q7', 'q8', 'q9'].map(code => byItem.get(code))
  const noUse = days.every(value => value === 0)
  const applicable = noUse ? [car] : [car, ...follow]
  const consistent = !noUse || follow.every(value => value == null || value === 2)
  const complete = consistent && days.every(value => typeof value === 'number')
    && applicable.every(value => value === 0 || value === 1)
  const value = complete ? applicable.filter(value => value === 1).length : null
  return {
    scores: base.scores.map(score => ({ ...score, value, range: { min: 0, max: 6 },
      status: complete ? 'calculated' : 'not_calculable' })),
    quality: complete ? { status: 'interpretable', flags: [] } : { status: 'invalid', flags: ['score_not_calculable'] },
  }
}
