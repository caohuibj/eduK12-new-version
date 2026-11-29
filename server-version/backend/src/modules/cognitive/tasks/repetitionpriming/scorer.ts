import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { exposureMs, maxExposureMs, maxFrameGapMs, schedule } from './protocol'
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
  const items = schedule(randomSeed, config.totalTrials)
  const pairs = Array.from({ length: config.totalTrials / 3 }, () => ({
    exposed: false,
    seen: null as boolean | null,
    unseen: null as boolean | null,
  }))
  let interrupted = false
  for (const [i, trial] of trials.entries()) {
    const q = items[i],
      row = trialSchema.parse(trial.payload)
    if (trial.trialIndex !== i || q.stage !== row.stage || q.item.key !== row.itemId)
      throw new CognitiveScoringInputError('Frozen stimulus or phase differs at ' + i)
    const pair = pairs[q.pair]
    interrupted ||= row.interrupted
    if (row.stage === 'study') {
      pair.exposed =
        !row.interrupted &&
        row.judgment !== null &&
        row.visibleMs >= exposureMs &&
        row.visibleMs <= maxExposureMs &&
        row.maxGapMs > 0 &&
        row.maxGapMs <= maxFrameGapMs
    } else if (!row.interrupted && row.choice !== null) {
      // An explicit "looked but could not recognize" (-1) is substantive and incorrect.
      pair[q.seen ? 'seen' : 'unseen'] = row.choice === q.options.indexOf(q.item.name)
    }
  }
  const intact = pairs.filter((p) => p.exposed && p.seen !== null && p.unseen !== null)
  const pairedCount = intact.length,
    seenCorrect = intact.filter((p) => p.seen).length,
    unseenCorrect = intact.filter((p) => p.unseen).length
  const exposureCount = pairs.filter((p) => p.exposed).length
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      pairedCount,
      exposureCount,
      seenUsable: pairs.filter((p) => p.exposed && p.seen !== null).length,
      unseenUsable: pairs.filter((p) => p.unseen !== null).length,
      seenCorrect,
      unseenCorrect,
      seenAccuracy: pairedCount ? seenCorrect / pairedCount : null,
      unseenAccuracy: pairedCount ? unseenCorrect / pairedCount : null,
      primingDifference: pairedCount ? (100 * (seenCorrect - unseenCorrect)) / pairedCount : null,
    },
    qualityFlags: {
      noPairs: !pairedCount,
      incomplete: pairedCount < pairs.length,
      exposureLoss: exposureCount < pairs.length,
      interrupted,
    },
  }
}
