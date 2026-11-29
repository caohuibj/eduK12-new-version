import { scoreScale, type ScaleCustomScorer } from '../scale-scoring'

// HealthMeasures, Pain Interference Scoring Manual (2021), p. 13.
// Pediatric self-report v2.0 8a: indexed by raw sum minus 8.
const conversion = [
  { tScore: 34.0, standardError: 5.6 },
  { tScore: 38.7, standardError: 4.4 },
  { tScore: 40.6, standardError: 4.2 },
  { tScore: 42.7, standardError: 3.8 },
  { tScore: 44.3, standardError: 3.7 },
  { tScore: 45.8, standardError: 3.4 },
  { tScore: 47.1, standardError: 3.3 },
  { tScore: 48.4, standardError: 3.2 },
  { tScore: 49.5, standardError: 3.2 },
  { tScore: 50.6, standardError: 3.1 },
  { tScore: 51.7, standardError: 3.1 },
  { tScore: 52.7, standardError: 3.1 },
  { tScore: 53.7, standardError: 3.0 },
  { tScore: 54.7, standardError: 3.0 },
  { tScore: 55.7, standardError: 3.0 },
  { tScore: 56.6, standardError: 3.0 },
  { tScore: 57.6, standardError: 3.0 },
  { tScore: 58.5, standardError: 3.0 },
  { tScore: 59.5, standardError: 3.0 },
  { tScore: 60.4, standardError: 3.0 },
  { tScore: 61.4, standardError: 3.0 },
  { tScore: 62.4, standardError: 3.0 },
  { tScore: 63.4, standardError: 3.0 },
  { tScore: 64.4, standardError: 3.0 },
  { tScore: 65.4, standardError: 3.1 },
  { tScore: 66.5, standardError: 3.1 },
  { tScore: 67.6, standardError: 3.2 },
  { tScore: 68.8, standardError: 3.2 },
  { tScore: 70.1, standardError: 3.3 },
  { tScore: 71.5, standardError: 3.4 },
  { tScore: 73.2, standardError: 3.7 },
  { tScore: 75.0, standardError: 3.8 },
  { tScore: 78.0, standardError: 4.3 },
] as const

export const promisPediatricPain8aScorer: ScaleCustomScorer = ({ definition, answers }) => {
  const { scorerKey: _scorerKey, ...scoring } = definition.scoring
  const base = scoreScale({ ...definition, scoring }, answers)
  const raw = base.scores.find(score => score.key === 'raw')?.value
  const conversionRow = raw == null ? undefined : conversion[raw - 8]
  const scores = base.scores.map(score => {
    if (score.key === 'raw') return score
    const isTScore = score.key === 'tscore'
    const estimate = isTScore ? conversionRow?.tScore : conversionRow?.standardError
    return { ...score, value: estimate ?? null, range: isTScore ? { min: 34, max: 78 } : { min: 3, max: 5.6 } }
  })
  return { scores, quality: base.quality }
}
