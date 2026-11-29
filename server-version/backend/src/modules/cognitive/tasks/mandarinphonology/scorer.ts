import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { answerFor, conditions, formalItems } from './protocol'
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
  const schedule = formalItems(randomSeed, config.totalTrials)
  const counts = { rime: 0, tone: 0, onset: 0 },
    hits = { ...counts }
  let validCount = 0,
    replayCount = 0,
    interrupted = false,
    unclear = false
  for (const [index, trial] of trials.entries()) {
    const row = trialSchema.parse(trial.payload),
      item = schedule[index]
    if (trial.trialIndex !== index || row.itemId !== item.id)
      throw new CognitiveScoringInputError('Unexpected frozen stimulus at ' + index)
    if (row.homeSpeech !== trials[0].payload.homeSpeech || row.pinyin !== trials[0].payload.pinyin)
      throw new CognitiveScoringInputError('Language context changed during attempt')
    if (row.completedPlays === 2) replayCount++
    if (row.interrupted) interrupted = true
    if (!row.audible && !row.interrupted) unclear = true
    if (row.response === null) continue
    counts[item.condition]++
    hits[item.condition] += Number(row.response === answerFor(item))
    validCount++
  }
  const metrics: Record<string, number | null> = { validCount, replayCount }
  for (const c of conditions) {
    metrics[c + 'Count'] = counts[c]
    metrics[c + 'Correct'] = hits[c]
    metrics[c + 'Accuracy'] = counts[c] ? hits[c] / counts[c] : null
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: {
      noValid: validCount === 0,
      incomplete: validCount < config.totalTrials,
      interrupted,
      unclear,
    },
  }
}
