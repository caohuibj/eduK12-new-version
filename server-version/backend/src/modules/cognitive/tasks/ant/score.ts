import { CognitiveScoringInputError, type ScoringTrial, type CognitiveScoreResult } from '../../cognitive.types'
import { comparisons, conditions } from './conditions'
import { formalPlan, formalTiming, cueTypes, type Cue, type Flanker } from './protocol'
import { antTrialSchema, type AntConfig, type AntTrial } from './schema'

interface Tally { valid: number; correct: number; sum: number }

export function scoreAnt(input: { config: AntConfig; trials: ScoringTrial<AntTrial>[]; randomSeed?: string }): CognitiveScoreResult {
  const total = input.config.totalTrials
  if (!input.randomSeed) throw new CognitiveScoringInputError('ANT requires the frozen session seed')
  if (input.trials.length !== total) throw new CognitiveScoringInputError('ANT expects ' + total + ' formal trials, got ' + input.trials.length)
  const plan = formalPlan(input.randomSeed, total)
  const tally = Object.fromEntries(conditions.map(key => [key, { valid: 0, correct: 0, sum: 0 }])) as Record<Cue | Flanker, Tally>
  const inputs = new Set<string>()
  let valid = 0
  let correct = 0
  let omissions = 0
  let prematureCount = 0
  let interruptionCount = 0
  let timingDeviations = 0
  for (const [i, record] of input.trials.entries()) {
    const t = antTrialSchema.parse(record.payload)
    const stimulus = plan[i]
    if (record.trialIndex !== i || (Object.keys(stimulus) as (keyof typeof stimulus)[]).some(key => stimulus[key] !== t[key])) {
      throw new CognitiveScoringInputError('ANT formal stimulus differs from frozen plan at ' + i)
    }
    const rt = t.answer ? t.answer.atMs - t.targetOnMs : null
    if (t.answer) inputs.add(t.answer.input)
    const premature = t.premature || (rt !== null && rt < 150)
    const deviations = [
      t.cueOnMs - t.preCueMs,
      t.cueOffMs - t.cueOnMs - formalTiming.cueMs,
      t.targetOnMs - t.cueOffMs - formalTiming.postCueMs,
      t.targetOffMs - (t.answer?.atMs ?? t.targetOnMs + formalTiming.windowMs),
      t.endMs - formalTiming.trialMs,
    ]
    const timingIssue = deviations.some(delta => Math.abs(delta) > 50)
    if (t.interrupted) interruptionCount++
    if (premature) prematureCount++
    if (timingIssue) timingDeviations++
    if (t.interrupted || premature || timingIssue) continue
    valid++
    if (rt === null) omissions++
    const hit = t.answer?.direction === stimulus.direction && rt !== null
    if (hit) correct++
    for (const key of [stimulus.cue, stimulus.flanker]) {
      const cell = tally[key]
      cell.valid++
      if (hit && rt !== null) { cell.correct++; cell.sum += rt }
    }
  }
  const accuracy = valid > 0 ? correct / valid : null
  const lowAccuracy = accuracy === null || accuracy <= 0.5
  const mixedInput = inputs.size > 1
  const flags: Record<string, boolean> = { noUsableTrials: !valid, lowAccuracy, mixedInput, excludedTrials: valid < total }
  const metrics: Record<string, number | null> = {
    accuracy, validTrials: valid, scheduledTrials: total, omissions, prematureCount, interruptionCount, timingDeviations,
  }
  for (const key of conditions) {
    const { valid: n, correct: hits, sum } = tally[key]
    const expected = total / (cueTypes.some(cue => cue === key) ? 4 : 3)
    const stable = n >= expected * 0.75 && hits >= Math.max(4, expected / 2)
    metrics[key + 'Accuracy'] = n > 0 ? hits / n : null
    metrics[key + 'ValidCount'] = n
    metrics[key + 'CorrectCount'] = hits
    metrics[key + 'CorrectMeanRtMs'] = stable && !lowAccuracy && !mixedInput ? sum / hits : null
  }
  for (const { key, first, second } of comparisons) {
    const a = metrics[first + 'CorrectMeanRtMs']
    const b = metrics[second + 'CorrectMeanRtMs']
    metrics[key + 'MeanRtDifferenceMs'] = a === null || b === null ? null : a - b
    flags[key + 'Unavailable'] = metrics[key + 'MeanRtDifferenceMs'] === null
  }
  return { score: 0, showProductIndex: false, metrics, qualityFlags: flags }
}
