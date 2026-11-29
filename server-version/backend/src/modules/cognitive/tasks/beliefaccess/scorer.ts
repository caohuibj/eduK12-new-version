import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { isFalseBeliefItem, itemOrder } from './protocol'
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
    beliefAnswered: 0,
    factCorrect: 0,
    factCount: 0,
    memoryCorrect: 0,
    memoryCount: 0,
    controlFailedCount: 0,
    controlledCount: 0,
    controlledCorrect: 0,
    falseBeliefCount: 0,
    falseBeliefCorrect: 0,
    accessCount: 0,
    accessCorrect: 0,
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
    const [belief, fact, memory] = row.answers
    if (belief !== null) counts.beliefAnswered++
    if (fact !== null) counts.factCount++
    if (memory !== null) counts.memoryCount++
    const factPassed = fact === answers[1],
      memoryPassed = memory === answers[2]
    counts.factCorrect += Number(factPassed)
    counts.memoryCorrect += Number(memoryPassed)
    if (!factPassed || !memoryPassed) {
      counts.controlFailedCount++
      continue
    }
    if (belief === null) continue
    counts.controlledCount++
    const correct = Number(belief === answers[0])
    counts.controlledCorrect += correct
    if (isFalseBeliefItem(config.band, row.itemId)) {
      counts.falseBeliefCount++
      counts.falseBeliefCorrect += correct
    } else {
      counts.accessCount++
      counts.accessCorrect += correct
    }
  }
  const ratio = (correct: number, valid: number) => (valid ? correct / valid : null)
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      ...counts,
      controlledAccuracy: ratio(counts.controlledCorrect, counts.controlledCount),
      falseBeliefAccuracy: ratio(counts.falseBeliefCorrect, counts.falseBeliefCount),
      accessAccuracy: ratio(counts.accessCorrect, counts.accessCount),
    },
    qualityFlags: {
      noValid: counts.controlledCount === 0,
      incomplete: counts.skippedCount > 0,
      interrupted: counts.interruptedCount > 0,
      controlsLimited: counts.controlFailedCount > 0,
    },
  }
}
