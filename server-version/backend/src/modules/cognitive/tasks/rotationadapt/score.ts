import type { ScoringTrial } from '../../cognitive.types'
import { observations, increasing, mean, result, reject } from '../../device-performance/measurement'
import { material, movements, signFor, wrap, degrees } from './protocol'
import { trialSchema, type Config, type RecordRow } from './schema'
export function score(input: { config: Config; randomSeed?: string; trials: ScoringTrial<RecordRow>[] }) {
  const baseline: number[] = [],
    early: number[] = [],
    late: number[] = [],
    wash: number[] = [],
    effects: number[] = [],
    after: number[] = []
  const cal = input.config.calibration
  let matching = 0
  let valid = 0,
    excluded = 0,
    validMoves = 0
  for (const row of observations(material, trialSchema, input)) {
    const plan = movements(input.randomSeed!, row.block),
      s = signFor(input.randomSeed!)
    let usable = row.status === 'complete' && row.moves.length === plan.length
    const errors = row.moves.map((m, i) => {
      const p = plan[i],
        points = m.points,
        start = points[0],
        end = points[points.length - 1]
      if (m.angle !== p.angle || m.rotation !== p.rotation || !increasing(points.map((x) => x[0])))
        reject('到达动作的目标、视觉旋转或采样顺序不符')
      const radius = Math.hypot(end[1], end[2])
      if (
        points.length < 3 ||
        Math.hypot(start[1], start[2]) > 0.13 ||
        radius < 0.95 ||
        radius > 1.5 ||
        end[0] - start[0] > 5000 ||
        points.slice(0, -1).some((x) => Math.hypot(x[1], x[2]) >= 1)
      )
        usable = false
      return s * wrap(degrees(end[1], end[2]) - m.angle)
    })
    if (!usable) {
      excluded++
      continue
    }
    valid++
    validMoves += errors.length
    if (cal?.kind === 'pointer' && cal.pointer === row.pointer && Math.abs(row.radiusPx - cal.radiusPx) <= 1)
      matching++
    const b = mean(errors.slice(0, 4))!,
      e = mean(errors.slice(4, 8))! + 30,
      l = mean(errors.slice(12, 16))! + 30,
      w = mean(errors.slice(16, 20))!
    baseline.push(b)
    early.push(e)
    late.push(l)
    wash.push(w)
    effects.push(e - l)
    after.push(b - w)
  }
  const angleMean = (values: number[]) => {
    const m = mean(values)
    return m === null ? null : Math.round(m * 1000) / 1000 || 0
  }
  const score = result(
    {
      rigPointErrorPx: valid && matching === valid && cal?.kind === 'pointer' ? cal.maxPointErrorPx : null,
      adaptationDeg: angleMean(effects),
      aftereffectDeg: angleMean(after),
      baselineDeg: angleMean(baseline),
      earlyFeedbackDeg: angleMean(early),
      lateFeedbackDeg: angleMean(late),
      washoutDeg: angleMean(wash),
      validMoves,
    },
    valid,
    excluded,
  )
  return { ...score, qualityFlags: { ...score.qualityFlags, unverifiedDevice: !valid || matching !== valid } }
}
