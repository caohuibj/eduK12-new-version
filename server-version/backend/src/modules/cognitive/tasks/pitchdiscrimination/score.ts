import type { ScoringTrial, CognitiveScoreResult } from '../../cognitive.types'
import { readSoundPairs } from '../../hearing-task/observations'
import { pitchPlan } from './protocol'
import { trialSchema, type SoundConfig, type SoundRecord } from './schema'

export function score(input: {
  randomSeed?: string
  config: SoundConfig
  trials: ScoringTrial<SoundRecord>[]
}): CognitiveScoreResult {
  const total = input.config.totalTrials
  const empty = () => ({ valid: 0, answered: 0, correct: 0 })
  const cells = { fine: empty(), middle: empty(), wide: empty() }
  const { counts, flags } = readSoundPairs(
    input.randomSeed,
    total,
    input.trials,
    pitchPlan,
    (t) => trialSchema.parse(t),
    (q, answer) => {
      const cell = cells[q.level]
      cell.valid++
      if (answer !== null) {
        cell.answered++
        if (answer === (q.firstHz > q.secondHz ? 0 : 1)) cell.correct++
      }
    },
  )
  const metrics: Record<string, number | null> = { ...counts }
  const qualityFlags: Record<string, boolean> = { ...flags }
  for (const [key, cell] of Object.entries(cells)) {
    metrics[key + 'Valid'] = cell.valid
    metrics[key + 'Answered'] = cell.answered
    metrics[key + 'Correct'] = cell.correct
    metrics[key + 'Accuracy'] = cell.answered ? cell.correct / cell.valid : null
    qualityFlags[key + 'Sparse'] = cell.answered < total / 6
  }
  return { score: 0, showProductIndex: false, metrics, qualityFlags }
}
