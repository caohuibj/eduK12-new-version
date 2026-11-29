import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { formalItems, answerFor, structure } from './protocol'
import { trialSchema, type Config, type Trial } from './schema'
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
  const items = formalItems(randomSeed, config.totalTrials)
  const counts = { horizontal: 0, vertical: 0 },
    correct = { ...counts }
  let validCount = 0,
    specialCount = 0,
    specialChoices = 0,
    interrupted = false
  for (const [index, trial] of trials.entries()) {
    const item = items[index],
      row = trialSchema.parse(trial.payload)
    if (trial.trialIndex !== index || item.id !== row.itemId)
      throw new CognitiveScoringInputError('Formal stimulus differs from frozen schedule at ' + index)
    if (row.interrupted) interrupted = true
    if (row.choice === null) continue
    const expected = answerFor(item)
    const condition = structure(item)
    validCount++
    counts[condition]++
    correct[condition] += Number(row.choice === expected)
    if (expected === 1) {
      specialCount++
      specialChoices += Number(row.choice === 0)
    }
  }
  const metrics: Record<string, number | null> = {
    validCount,
    illegalCount: specialCount,
    illegalAccepted: specialChoices,
    illegalAcceptanceRate: specialCount ? specialChoices / specialCount : null,
  }
  for (const key of ['horizontal', 'vertical'] as const) {
    metrics[key + 'Count'] = counts[key]
    metrics[key + 'Correct'] = correct[key]
    metrics[key + 'Accuracy'] = counts[key] ? correct[key] / counts[key] : null
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: { noValid: validCount === 0, incomplete: validCount < config.totalTrials, interrupted },
  }
}
