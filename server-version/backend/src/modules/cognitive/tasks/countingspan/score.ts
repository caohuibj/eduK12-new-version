import { CognitiveScoringInputError, type CognitiveScoreResult, type ScoringTrial } from '../../cognitive.types'
import { countingSpanPlan, countTargets } from './protocol'
import { trialSchema, type CountingConfig, type CountingRecord } from './schema'

export function scoreCountingSpan({ randomSeed, config, trials }: {
  randomSeed?: string; config: CountingConfig; trials: ScoringTrial<CountingRecord>[]
}): CognitiveScoreResult {
  if (!randomSeed) throw new CognitiveScoringInputError('Counting span requires a frozen session seed')
  if (trials.length !== config.totalTrials) throw new CognitiveScoringInputError('Counting span expects ' + config.totalTrials + ' sets, got ' + trials.length)
  const plan = countingSpanPlan(randomSeed, config.totalTrials)
  let validSets = 0
  let validPositions = 0
  let countAnswered = 0
  let recallAnswered = 0
  let countCorrect = 0
  let recallCorrectPositions = 0
  let ownCountMatches = 0
  let pairedAnswers = 0
  for (const [i, record] of trials.entries()) {
    const t = trialSchema.parse(record.payload)
    const expected = plan[i].masks
    if (record.trialIndex !== i || t.masks.length !== expected.length || expected.some((mask, j) => mask !== t.masks[j])) {
      throw new CognitiveScoringInputError('Counting span stimulus differs from the frozen set at ' + i)
    }
    if (t.interrupted) continue
    validSets++
    validPositions += expected.length
    expected.forEach((mask, j) => {
      const answer = t.countAnswers[j]
      const recall = t.recallAnswers[j]
      const truth = countTargets(mask)
      if (answer !== null) countAnswered++
      if (recall !== null) recallAnswered++
      if (answer === truth) countCorrect++
      if (recall === truth) recallCorrectPositions++
      if (answer !== null && recall !== null) {
        pairedAnswers++
        if (answer === recall) ownCountMatches++
      }
    })
  }
  const countingAccuracy = countAnswered ? countCorrect / validPositions : null
  const recallPositionAccuracy = recallAnswered ? recallCorrectPositions / validPositions : null
  const ownCountRecallAccuracy = pairedAnswers ? ownCountMatches / pairedAnswers : null
  const interruptedSets = trials.length - validSets
  const qualityFlags = {
    noUsableData: countAnswered + recallAnswered === 0,
    thinCoverage: validSets < 2, interruptedSets: interruptedSets > 0,
    countOmissions: validPositions > countAnswered, recallOmissions: validPositions > recallAnswered,
    lowCountingAccuracy: countingAccuracy !== null && countingAccuracy < 0.8,
  }
  return { score: 0, showProductIndex: false, qualityFlags, metrics: {
    countingAccuracy, recallPositionAccuracy, ownCountRecallAccuracy, countCorrect, recallCorrectPositions,
    ownCountMatches, pairedAnswers, validSets, scheduledSets: trials.length, validPositions,
    countAnswered, recallAnswered, countOmissions: validPositions - countAnswered,
    recallOmissions: validPositions - recallAnswered, interruptedSets,
  } }
}
