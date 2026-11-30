import { CognitiveScoringInputError, type CognitiveScoreResult, type ScoringTrial } from '../../cognitive.types'
import { fractionRelation, fractionRelationsPlan, structures, type Structure } from './protocol'
import { trialSchema, type FractionConfig, type FractionRecord } from './schema'

interface Counts { valid: number; answered: number; correct: number }
const empty = (): Counts => ({ valid: 0, answered: 0, correct: 0 })
const accuracy = (counts: Counts) => counts.answered ? counts.correct / counts.valid : null

export function scoreFractionRelations({ config, randomSeed, trials }: {
  config: FractionConfig; randomSeed?: string; trials: ScoringTrial<FractionRecord>[]
}): CognitiveScoreResult {
  if (!randomSeed) throw new CognitiveScoringInputError('Fraction relations requires the frozen session seed')
  if (trials.length !== config.totalTrials) throw new CognitiveScoringInputError('Fraction relations expects ' + config.totalTrials + ' trials, got ' + trials.length)
  const plan = fractionRelationsPlan(randomSeed, config.totalTrials)
  const counts: Record<Structure, Counts> = {
    sameDenominator: empty(), sameNumerator: empty(), congruent: empty(), incongruent: empty(), equivalent: empty(),
  }
  const magnitude = empty()
  const all = empty()
  for (const [i, trial] of trials.entries()) {
    const record = trialSchema.parse(trial.payload)
    const item = plan[i]
    if (trial.trialIndex !== i || item.itemId !== record.itemId || item.left.some((x, j) => x !== record.left[j])
      || item.right.some((x, j) => x !== record.right[j])) throw new CognitiveScoringInputError('Fraction relations trial differs from frozen material at ' + i)
    if (record.interrupted) continue
    const answer = fractionRelation(item.left, item.right)
    const groups = [all, counts[item.structure]]
    if (answer !== 'equal') groups.push(magnitude)
    for (const group of groups) {
      group.valid++
      if (record.answer !== null) group.answered++
      if (record.answer === answer) group.correct++
    }
  }
  const interruptedTrials = trials.length - all.valid
  const skippedTrials = all.valid - all.answered
  const metrics: Record<string, number | null> = {
    magnitudeAccuracy: accuracy(magnitude), equivalenceAccuracy: accuracy(counts.equivalent),
    validTrials: all.valid, answeredTrials: all.answered, correctTrials: all.correct, plannedTrials: trials.length,
    magnitudeValid: magnitude.valid, magnitudeAnswered: magnitude.answered, magnitudeCorrect: magnitude.correct,
    skippedTrials, interruptedTrials,
  }
  for (const key of structures) {
    const c = counts[key]
    metrics[key + 'Valid'] = c.valid
    metrics[key + 'Answered'] = c.answered
    metrics[key + 'Correct'] = c.correct
    if (key !== 'equivalent') metrics[key + 'Accuracy'] = accuracy(c)
  }
  return { score: 0, showProductIndex: false, metrics, qualityFlags: {
    noUsableResponses: all.answered === 0, hasSkips: skippedTrials > 0, hasInterruptions: interruptedTrials > 0,
    incompleteCoverage: structures.some(key => !counts[key].answered),
  } }
}
