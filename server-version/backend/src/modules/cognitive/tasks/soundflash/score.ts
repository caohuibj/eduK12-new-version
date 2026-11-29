import type { ScoringTrial } from '../../cognitive.types'
import { observations, mean, result, reject } from '../../device-performance/measurement'
import { material, conditions, gapMs } from './protocol'
import { trialSchema, type Config, type RecordRow } from './schema'
export function score(input: { config: Config; randomSeed?: string; trials: ScoringTrial<RecordRow>[] }) {
  let valid = 0,
    excluded = 0,
    missed = 0,
    badTiming = 0
  const adjusted: number[] = [],
    cal = input.config.calibration
  let matching = 0
  const groups = new Map<string, number[]>(),
    offsets: number[] = []
  for (const row of observations(material, trialSchema, input)) {
    const plan = conditions(input.randomSeed!, row.block)
    if (row.status !== 'complete' || row.events.length !== plan.length) {
      excluded++
      continue
    }
    valid++
    const matched =
      cal?.kind === 'audio_visual' &&
      cal.sampleRate === row.clock.sampleRate &&
      cal.basis === row.clock.estimate
    if (matched) matching++
    row.events.forEach((e, i) => {
      if (
        i > 0 &&
        (e.scheduled - row.events[i - 1].scheduled < 1500 || e.scheduled < (row.events[i - 1].responded ?? 0))
      )
        reject('声光试次的间隔或次序不符')
      if (e.flashes !== plan[i].flashes || e.beeps !== plan[i].beeps) reject('声光数量与冻结条件不符')
      if (
        e.audio.length !== e.beeps ||
        e.visual.length !== e.flashes ||
        e.audio.some((v, j) => Math.abs(v - e.scheduled - j * gapMs) > 3) ||
        e.visual.some(
          (v, j) => Math.abs(v.on - e.scheduled - j * gapMs) > 22 || v.off - v.on < 4 || v.off - v.on > 35,
        )
      ) {
        badTiming++
        return
      }
      if (e.answer === null || e.responded === null) {
        missed++
        return
      }
      if (e.responded < e.scheduled + 2 * gapMs) reject('闪光报告早于刺激结束')
      if (e.audio.length && e.visual.length) {
        const delta = e.visual[0].on - e.audio[0]
        offsets.push(delta)
        if (matched) adjusted.push(delta + cal.displayResidualMs - cal.audioResidualMs)
      }
      const key = e.flashes + '/' + e.beeps,
        rows = groups.get(key) ?? []
      rows.push(e.answer)
      groups.set(key, rows)
    })
  }
  const rate = (k: string, n: number) => {
    const a = groups.get(k)
    return a ? mean(a.map((v) => Number(v === n))) : null
  }
  const f = rate('1/2', 2),
    fc = rate('1/1', 2),
    u = rate('2/1', 1),
    uc = rate('2/2', 1)
  const metrics: Record<string, number | null> = {
    calibratedVisualMinusAudioMs: mean(adjusted),
    fissionDifference: f === null || fc === null ? null : 100 * (f - fc),
    fusionDifference: u === null || uc === null ? null : 100 * (u - uc),
    estimatedVisualMinusAudioMs: mean(offsets),
    timingExcluded: badTiming,
    unanswered: missed,
  }
  for (const [k, id] of Object.entries({
    '1/2': 'oneTwo',
    '1/1': 'oneOne',
    '2/1': 'twoOne',
    '2/2': 'twoTwo',
    '1/0': 'oneSilent',
    '2/0': 'twoSilent',
    '0/1': 'soundOnlyOne',
    '0/2': 'soundOnlyTwo',
  })) {
    metrics[id + 'Count'] = groups.get(k)?.length ?? 0
    metrics[id + 'Rate'] = rate(
      k,
      k === '1/2' || k === '1/1' ? 2 : k === '2/1' || k === '2/2' ? 1 : Number(k[0]),
    )
  }
  const score = result(metrics, valid, excluded)
  score.qualityFlags.noValid = groups.size === 0
  return { ...score, qualityFlags: { ...score.qualityFlags, unverifiedDevice: !valid || matching !== valid } }
}
