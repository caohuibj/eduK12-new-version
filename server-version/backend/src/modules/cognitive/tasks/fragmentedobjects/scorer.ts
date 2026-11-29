import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { firstLevel, formalItems, matchesName } from './protocol'
import { trialSchema, type Trial, type Config } from './schema'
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
  const levels: number[] = []
  let fragmentCount = 0,
    wholeCount = 0,
    wholeCorrect = 0,
    verbatimCount = 0,
    interrupted = false
  let mode: Trial['entryMode'] | undefined
  for (const [index, trial] of trials.entries()) {
    const row = trialSchema.parse(trial.payload),
      item = items[index]
    if (trial.trialIndex !== index || item.id !== row.itemId || item.condition !== row.condition)
      throw new CognitiveScoringInputError('Unexpected image or condition at ' + index)
    if (mode && mode !== row.entryMode)
      throw new CognitiveScoringInputError('Entry mode differs within session')
    mode = row.entryMode
    const limit = 5 - firstLevel(item.condition),
      length = row.attempts.length
    const first = row.attempts.findIndex((a) => matchesName(item.id, a))
    const finished = first >= 0 || length === limit
    if (length > limit || (first >= 0 && first !== length - 1) || finished !== (row.status === 'completed'))
      throw new CognitiveScoringInputError('Attempts violate progressive presentation at ' + index)
    if (row.status === 'interrupted') interrupted = true
    if (row.status !== 'completed') continue
    if (row.entryMode === 'verbatim') verbatimCount++
    if (item.condition === 'whole') {
      wholeCount++
      if (first >= 0) wholeCorrect++
    } else {
      fragmentCount++
      if (first >= 0) levels.push(first + 1)
    }
  }
  levels.sort((a, b) => a - b)
  const n = levels.length,
    validCount = fragmentCount + wholeCount
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      validCount,
      fragmentCount,
      recognizedCount: n,
      unrecognizedCount: fragmentCount - n,
      medianFirstLevel: n ? (levels[Math.floor((n - 1) / 2)] + levels[Math.floor(n / 2)]) / 2 : null,
      wholeCount,
      wholeCorrect,
      wholeAccuracy: wholeCount ? wholeCorrect / wholeCount : null,
      firstAt1: levels.filter((i) => i === 1).length,
      firstAt2: levels.filter((i) => i === 2).length,
      firstAt3: levels.filter((i) => i === 3).length,
      firstAt4: levels.filter((i) => i === 4).length,
      verbatimCount,
    },
    qualityFlags: {
      noValid: validCount === 0,
      incomplete: validCount < config.totalTrials,
      interrupted,
      missingBaseline: wholeCount === 0,
    },
  }
}
