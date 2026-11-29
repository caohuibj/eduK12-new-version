import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

/** Schwartz (2021), PVQ-RR. Center each three-item mean on the person's 57-item mean. */
export const pvqRrCenteredScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const byKey = new Map(base.scores.map(score => [score.key, score.value]))
  const baseline = byKey.get('mrat')
  const scores = base.scores.map(score => {
    if (!score.key.endsWith('_centered')) return score
    const raw = byKey.get(score.key.slice(0, -'_centered'.length))
    const value = raw == null || baseline == null ? null : raw - baseline
    return { ...score, value, range: { min: -90 / 19, max: 90 / 19 } }
  })
  return { scores, quality: base.quality }
}
