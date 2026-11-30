import { COGNITIVE_SEEDS } from '../../../prisma/seeds/cognitive'
import { createSyntheticCognitiveAbilityFixture } from '../../modules/cognitive/onboarding/synthetic-ability-fixtures'

export function exactConfigFixture(id: { testType: string; engineVersion: string; scoringVersion: string }) {
  const { testType, engineVersion, scoringVersion } = id
  const seed = COGNITIVE_SEEDS.find(entry => entry.testType === testType
    && entry.engineVersion === engineVersion && entry.scoringVersion === scoringVersion)
  if (seed) return seed
  const synthetic = createSyntheticCognitiveAbilityFixture(id)
  if (!synthetic) throw new Error(`Missing exact config fixture for ${testType}/${engineVersion}/${scoringVersion}`)
  return { testType, engineVersion, scoringVersion, configVersion: '1.0.0-engineering', config: synthetic.config }
}
