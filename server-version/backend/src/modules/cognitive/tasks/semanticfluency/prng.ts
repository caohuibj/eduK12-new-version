import { seededRandom, shuffleInPlace } from '../../randomization-primitives'
import { SEMANTICFLUENCY_CATEGORIES } from './bank'

export function buildSemanticfluencyRounds(seed: string, totalTrials: number) {
  const categories = Array.from(
    { length: totalTrials },
    (_, i) => SEMANTICFLUENCY_CATEGORIES[i % SEMANTICFLUENCY_CATEGORIES.length],
  )
  return shuffleInPlace(categories, seededRandom(seed, 'semanticfluency')).map((category) => ({ category }))
}
