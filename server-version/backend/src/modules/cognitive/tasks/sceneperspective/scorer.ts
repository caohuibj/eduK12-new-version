import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { formalItems, answerFor, angle, selfChoice } from './protocol'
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
  const counts = { zero: 0, quarter: 0, opposite: 0 },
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
    const direction = angle(item.target)
    const condition = direction === 0 ? 'zero' : direction === 90 ? 'quarter' : 'opposite'
    validCount++
    counts[condition]++
    correct[condition] += Number(row.choice === expected)
    if (item.target !== 'south') {
      specialCount++
      specialChoices += Number(row.choice === selfChoice(item))
    }
  }
  const metrics: Record<string, number | null> = {
    validCount,
    shiftedCount: specialCount,
    selfChoiceCount: specialChoices,
    selfChoiceRate: specialCount ? specialChoices / specialCount : null,
  }
  for (const key of ['zero', 'quarter', 'opposite'] as const) {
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
