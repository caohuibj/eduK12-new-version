import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { formalItems, ratings } from './protocol'
import { trialSchema, type Config, type Trial } from './schema'

export function score({ config, trials, randomSeed }: { config: Config; trials: ScoringTrial<Trial>[]; randomSeed?: string }) {
  if (trials.length !== config.totalTrials) throw new CognitiveScoringInputError('Expected ' + config.totalTrials + ' formal records, received ' + trials.length)
  if (!randomSeed) throw new CognitiveScoringInputError('Missing frozen random seed')
  const items = formalItems(randomSeed, config.totalTrials)
  let judgedCount = 0, correct = 0, pairedCount = 0, interrupted = false, timingDeviation = false
  const bins = ratings.map(() => ({ count: 0, correct: 0 }))
  for (const [index, trial] of trials.entries()) {
    const row = trialSchema.parse(trial.payload)
    if (trial.trialIndex !== index || row.stimulusId !== items[index].stimulusId) throw new CognitiveScoringInputError('Formal stimulus differs from frozen schedule at ' + index)
    if (row.interrupted) interrupted = true
    // A completed judgment survives an interruption during the separate confidence step.
    // ±50 ms is an operational screen-timing tolerance, not an individual ability threshold.
    if (row.exposureMs !== null && (row.exposureMs < 150 || row.exposureMs > 250)) {
      if (!row.interrupted || row.choice !== null) timingDeviation = true
      continue
    }
    if (row.choice === null) continue
    const hit = Number(row.choice === items[index].target)
    judgedCount++
    correct += hit
    if (row.confidence === null) continue
    const bin = bins[row.confidence - 1]
    bin.count++
    bin.correct += hit
    pairedCount++
  }
  const metrics: Record<string, number | null> = {
    pairedCount, judgedCount, judgmentAccuracy: judgedCount ? correct / judgedCount : null,
  }
  for (const rating of ratings) {
    const bin = bins[rating - 1]
    metrics['confidence' + rating + 'Correct'] = bin.correct
    metrics['confidence' + rating + 'Count'] = bin.count
    metrics['confidence' + rating + 'Accuracy'] = bin.count ? bin.correct / bin.count : null
  }
  return {
    score: 0, showProductIndex: false, metrics,
    qualityFlags: { noJudgments: judgedCount === 0, timingDeviation, noPairs: pairedCount === 0, incompletePairs: pairedCount < config.totalTrials, interrupted },
  }
}
