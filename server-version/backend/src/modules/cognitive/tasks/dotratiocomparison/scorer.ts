import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { dotPlan, ratios, areaConditions, durationMs, fixationMs } from './protocol'
import { trialSchema, type Config, type Trial } from './schema'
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
  const expected = dotPlan(randomSeed, config.totalTrials)
  const keys = [...ratios, ...areaConditions, 'moreWide', 'moreNarrow'] as const
  const groups = Object.fromEntries(keys.map((k) => [k, { n: 0, hits: 0, answered: 0 }]))
  const exposures: number[] = []
  let validCount = 0,
    correctCount = 0,
    omissions = 0,
    interruptedCount = 0,
    timingExcludedCount = 0,
    prematureCount = 0,
    previousEnd = 0
  trials.forEach((t, i) => {
    const r = trialSchema.parse(t.payload),
      s = expected[i]
    if (t.trialIndex !== i || r.itemId !== s.id || r.fixationAtMs < previousEnd)
      throw new CognitiveScoringInputError('Unexpected frozen array or overlapping clock at ' + i)
    previousEnd = r.endAtMs
    if (r.interrupted) {
      interruptedCount++
      return
    }
    if (r.premature) {
      prematureCount++
      return
    }
    const exposure = r.hiddenAtMs! - r.presentedAtMs!
    if (
      Math.abs(exposure - durationMs) > 40 ||
      Math.abs(r.presentedAtMs! - r.fixationAtMs - fixationMs) > 90 ||
      r.maxFrameGapMs > 55 ||
      r.frameCount < 4
    ) {
      timingExcludedCount++
      return
    }
    validCount++
    exposures.push(exposure)
    const hit = Number(r.response === s.moreSide)
    correctCount += hit
    omissions += Number(r.response === null)
    for (const k of [s.ratio, s.area, s.moreSpread ? 'moreWide' : 'moreNarrow']) {
      groups[k].n++
      groups[k].hits += hit
      groups[k].answered += Number(r.response !== null)
    }
  })
  exposures.sort((a, b) => a - b)
  const n = exposures.length
  const answeredCount = validCount - omissions
  const metrics: Record<string, number | null> = {
    scheduledCount: config.totalTrials,
    validCount,
    correctCount,
    answeredCount,
    omissions,
    interruptedCount,
    timingExcludedCount,
    prematureCount,
    accuracy: answeredCount ? correctCount / validCount : null,
    medianExposureMs: n ? (exposures[(n - 1) >> 1] + exposures[n >> 1]) / 2 : null,
  }
  for (const k of keys) {
    const { n, hits, answered } = groups[k]
    metrics[k + 'Count'] = n
    metrics[k + 'Correct'] = hits
    metrics[k + 'Accuracy'] = answered ? hits / n : null
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: {
      noValid: !validCount,
      noChoices: validCount > 0 && answeredCount === 0,
      excluded: validCount < config.totalTrials,
      omissions: omissions > 0,
    },
  }
}
