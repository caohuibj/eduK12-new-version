import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

const components = {
  internalising: ['emotional', 'peer'],
  externalising: ['conduct', 'hyperactivity'],
  total_difficulties: ['emotional', 'conduct', 'hyperactivity', 'peer'],
} as const

export const sdqSelfCore25Scorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const byKey = new Map(base.scores.map(score => [score.key, score]))
  const scores = base.scores.map(score => {
    const keys = components[score.key as keyof typeof components]
    if (!keys) return { ...score, value: score.value == null ? null : Math.round(score.value) }
    const parts = keys.map(key => byKey.get(key)!)
    const unavailable = parts.some(part => part.value == null)
    const partial = parts.some(part => part.prorated)
    const status = unavailable ? 'not_calculable' as const : partial ? 'limited' as const : 'calculated' as const
    return { ...score, value: unavailable ? null : parts.reduce((sum, part) => sum + Math.round(part.value!), 0),
      prorated: !unavailable && partial, status }
  })
  const invalid = scores.some(score => score.status === 'not_calculable')
  const limited = scores.some(score => score.status === 'limited')
  return { scores, quality: { status: invalid ? 'invalid' : limited ? 'limited' : 'interpretable', flags: base.quality.flags } }
}
