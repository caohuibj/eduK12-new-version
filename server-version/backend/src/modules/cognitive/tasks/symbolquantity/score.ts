import { CognitiveScoringInputError, type ScoringTrial, type CognitiveScoreResult } from '../../cognitive.types'
import { symbolQuantityPlan } from './protocol'
import { trialSchema, type QuantityConfig, type QuantityRecord } from './schema'

export function scoreSymbolQuantity(input: { randomSeed?: string; config: QuantityConfig; trials: ScoringTrial<QuantityRecord>[] }): CognitiveScoreResult {
  const total = input.config.totalTrials
  if (!input.randomSeed) throw new CognitiveScoringInputError('Symbol quantity needs a frozen seed')
  if (input.trials.length !== total) throw new CognitiveScoringInputError('Symbol quantity expects ' + total + ' records, got ' + input.trials.length)
  const plan = symbolQuantityPlan(input.randomSeed, total)
  const cells = { numberToDots: { valid: 0, answered: 0, correct: 0 }, dotsToNumber: { valid: 0, answered: 0, correct: 0 } }
  for (const [i, row] of input.trials.entries()) {
    const t = trialSchema.parse(row.payload)
    const q = plan[i]
    if (row.trialIndex !== i || t.itemId !== q.itemId) throw new CognitiveScoringInputError('Symbol quantity item does not match frozen plan at ' + i)
    if (t.interrupted) continue
    const cell = cells[q.direction]
    cell.valid++
    if (t.answerIndex === null) continue
    cell.answered++
    if (q.options[t.answerIndex] === q.target) cell.correct++
  }
  const metrics: Record<string, number | null> = { scheduledTrials: total }
  for (const [direction, c] of Object.entries(cells)) {
    metrics[direction + 'Valid'] = c.valid
    metrics[direction + 'Answered'] = c.answered
    metrics[direction + 'Correct'] = c.correct
    metrics[direction + 'Accuracy'] = c.answered ? c.correct / c.valid : null
  }
  const valid = cells.numberToDots.valid + cells.dotsToNumber.valid
  const answered = cells.numberToDots.answered + cells.dotsToNumber.answered
  metrics.interruptedTrials = total - valid
  metrics.skippedTrials = valid - answered
  const qualityFlags = {
    noUsableAnswers: answered === 0, interruption: valid < total, skipped: valid > answered,
    sparseNumberToDots: cells.numberToDots.answered < total / 4,
    sparseDotsToNumber: cells.dotsToNumber.answered < total / 4,
  }
  return { score: 0, showProductIndex: false, metrics, qualityFlags }
}
