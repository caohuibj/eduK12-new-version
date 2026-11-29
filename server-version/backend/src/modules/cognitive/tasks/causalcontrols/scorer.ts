import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { itemOrder } from './protocol'
import keys from './answer-key.json'
import { trialSchema, type Config, type Trial } from './schema'
const correctOptions: Record<string, number[]> = keys
export function score({
  config,
  randomSeed,
  trials,
}: {
  config: Config
  randomSeed?: string
  trials: ScoringTrial<Trial>[]
}) {
  if (trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError(
      'Expected ' + config.totalTrials + ' formal records, received ' + trials.length,
    )
  if (!randomSeed) throw new CognitiveScoringInputError('Missing frozen random seed')
  const order = itemOrder(config.band, config.totalTrials, randomSeed)
  const counts = {
    scheduledCount: 0,
    interruptedCount: 0,
    skippedCount: 0,
    comparisonCount: 0,
    comparisonCorrect: 0,
    conclusionCount: 0,
    conclusionCorrect: 0,
  }
  counts.scheduledCount = config.totalTrials
  for (const [index, trial] of trials.entries()) {
    const row = trialSchema.parse(trial.payload)
    if (trial.trialIndex !== index || row.itemId !== order[index])
      throw new CognitiveScoringInputError('Unexpected frozen story at index ' + index)
    if (row.interrupted) {
      counts.interruptedCount++
      continue
    }
    const answers = correctOptions[row.itemId]
    counts.skippedCount += row.answers.filter((v) => v === null).length
    const [comparison, conclusion] = row.answers
    if (comparison !== null) {
      counts.comparisonCount++
      counts.comparisonCorrect += Number(comparison === answers[0])
    }
    if (conclusion !== null) {
      counts.conclusionCount++
      counts.conclusionCorrect += Number(conclusion === answers[1])
    }
  }
  const ratio = (correct: number, valid: number) => (valid ? correct / valid : null)
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      ...counts,
      comparisonAccuracy: ratio(counts.comparisonCorrect, counts.comparisonCount),
      conclusionAccuracy: ratio(counts.conclusionCorrect, counts.conclusionCount),
    },
    qualityFlags: {
      noValid: counts.comparisonCount + counts.conclusionCount === 0,
      incomplete: counts.skippedCount > 0,
      interrupted: counts.interruptedCount > 0,
    },
  }
}
