import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { factOrder, normalizeAnswer } from './protocol'
import accepted from './answers.json'
import { trialSchema, type Config, type Trial } from './schema'
const keys: Record<string, string[]> = accepted
function middle(times: number[]) {
  times.sort((a, b) => a - b)
  const i = Math.floor(times.length / 2)
  return times.length ? (times[(times.length - 1) >> 1] + times[i]) / 2 : null
}
export function score({
  config,
  trials,
  randomSeed,
}: {
  config: Config
  trials: ScoringTrial<Trial>[]
  randomSeed?: string
}) {
  if (trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError(
      'Expected ' + config.totalTrials + ' formal records, received ' + trials.length,
    )
  if (!randomSeed) throw new CognitiveScoringInputError('Missing frozen random seed')
  const order = factOrder(config.gradeBand, config.totalTrials, randomSeed),
    recalls: number[] = [],
    typing: number[] = []
  let answeredCount = 0,
    correctCount = 0,
    unansweredCount = 0,
    interruptedCount = 0
  trials.forEach((t, i) => {
    const row = trialSchema.parse(t.payload)
    if (t.trialIndex !== i || row.itemId !== order[i])
      throw new CognitiveScoringInputError('Unexpected frozen recall prompt at ' + i)
    if (row.interrupted) {
      interruptedCount++
      return
    }
    if (row.text === null) {
      unansweredCount++
      return
    }
    answeredCount++
    const marked = row.markedMs!
    typing.push(row.elapsedMs - marked)
    if (keys[row.itemId].some((x) => normalizeAnswer(x) === normalizeAnswer(row.text!))) {
      correctCount++
      recalls.push(marked)
    }
  })
  const validCount = answeredCount + unansweredCount
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      scheduledCount: config.totalTrials,
      validCount,
      answeredCount,
      correctCount,
      unmatchedCount: answeredCount - correctCount,
      unansweredCount,
      interruptedCount,
      recallAccuracy: validCount ? correctCount / validCount : null,
      answeredAccuracy: answeredCount ? correctCount / answeredCount : null,
      medianRecallMs: middle(recalls),
      medianEntryMs: middle(typing),
    },
    qualityFlags: {
      noValid: validCount === 0,
      interrupted: interruptedCount > 0,
      noLatency: correctCount === 0,
    },
  }
}
