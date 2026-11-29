import type { ScoringTrial } from '../../cognitive.types'
import { observations, increasing, mean, deviation, result, reject } from '../../device-performance/measurement'
import { material, periodFor, paced, silent } from './protocol'
import { trialSchema, type Config, type RecordRow } from './schema'
export function score(input: { config: Config; randomSeed?: string; trials: ScoringTrial<RecordRow>[] }) {
  const adjusted: number[] = [],
    cal = input.config.calibration
  let matching = 0
  const errors: number[] = [],
    intervals: number[] = [],
    cvs: number[] = []
  let valid = 0,
    excluded = 0,
    extra = 0,
    pacedHits = 0,
    silentHits = 0
  for (const row of observations(material, trialSchema, input)) {
    const p = periodFor(input.randomSeed!, row.block)
    if (
      row.period !== p ||
      !increasing(row.beats) ||
      !increasing(row.taps) ||
      row.taps.some((t) => t > row.ended)
    )
      reject('节拍来源、次序或按键时段不符')
    if (
      row.status === 'interrupted' ||
      row.beats.length !== paced ||
      row.ended < row.beats[0] + (paced + silent - 0.5) * p ||
      row.beats.some((b, i) => Math.abs(b - row.beats[0] - i * p) > 2)
    ) {
      excluded++
      continue
    }
    valid++
    const matched =
      cal?.kind === 'keyboard_audio' &&
      cal.sampleRate === row.clock.sampleRate &&
      cal.basis === row.clock.estimate
    if (matched) matching++
    const taps = new Map<number, number>()
    for (const t of row.taps) {
      const slot = Math.round((t - row.beats[0]) / p),
        delta = Math.abs(t - row.beats[0] - p * slot)
      if (slot < 0 || slot >= paced + silent || delta > 0.45 * p) {
        extra++
        continue
      }
      const prior = taps.get(slot)
      if (prior !== undefined) extra++
      if (prior === undefined || delta < Math.abs(prior - row.beats[0] - p * slot)) taps.set(slot, t)
    }
    const gaps: number[] = []
    for (const [slot, t] of taps) {
      if (slot < paced) {
        if (slot >= 2) {
          pacedHits++
          errors.push(Math.abs(t - row.beats[slot]))
          if (matched) adjusted.push(Math.abs(t - row.beats[slot] - cal.keyEventLagMs - cal.audioResidualMs))
        }
      } else {
        silentHits++
        const prev = taps.get(slot - 1)
        if (slot > paced && prev !== undefined) gaps.push(t - prev)
      }
    }
    intervals.push(...gaps)
    const avg = mean(gaps),
      sd = deviation(gaps)
    if (gaps.length >= 3 && avg && sd !== null) cvs.push(sd / avg)
  }
  const score = result(
    {
      calibratedAsynchronyMs: adjusted.length >= 4 ? mean(adjusted) : null,
      estimatedAsynchronyMs: errors.length >= 4 ? mean(errors) : null,
      continuationCv: mean(cvs),
      continuationIntervalMs: intervals.length >= 3 ? mean(intervals) : null,
      pacedHits,
      silentHits,
      extraTaps: extra,
      intervalCount: intervals.length,
    },
    valid,
    excluded,
  )
  score.qualityFlags.noValid = !pacedHits && !silentHits
  return { ...score, qualityFlags: { ...score.qualityFlags, unverifiedDevice: !valid || matching !== valid } }
}
