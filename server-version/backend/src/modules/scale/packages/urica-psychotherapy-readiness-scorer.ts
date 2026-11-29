import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

export const uricaReadinessScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const mean = new Map(base.scores.map(score => [score.key, score.value]))
  const pre = mean.get('pre'), contemplation = mean.get('contemplation')
  const action = mean.get('action'), maintenance = mean.get('maintenance')
  const readiness = pre == null || contemplation == null || action == null || maintenance == null
    ? null : contemplation + action + maintenance - pre
  return { ...base, scores: base.scores.map(score => score.key === 'readiness' ? { ...score, value: readiness, range: { min: -2, max: 14 } } : score) }
}
