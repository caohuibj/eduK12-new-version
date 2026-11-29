import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

export const asqOutpatientScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const byItem = new Map(answers.map(a => [a.itemCode, a.responseValue]))
  const current = byItem.get('q5')
  const first = ['q1', 'q2', 'q3', 'q4'].map(code => byItem.get(code))
  const triggered = first.some(value => value === 1 || value === 2)
  let route = 3 // Incomplete screen: check with the patient in person.
  if (current === 1) route = 2
  else if (triggered && current === 0) route = 1
  else if (first.every(value => value === 0) && (current === 0 || current === 3 || current == null)) route = 0
  const empty = answers.length === 0
  return {
    scores: base.scores.map(score => ({ ...score, value: empty ? null : route, range: { min: 0, max: 3 },
      status: empty ? 'not_calculable' : 'calculated' })),
    quality: empty ? { status: 'invalid', flags: ['missing_items', 'score_not_calculable'] } : { status: 'interpretable', flags: [] },
  }
}
