import type { ScoringTrial } from '../../cognitive.types'
import { mean, reject, increasing, result } from '../../device-performance/measurement'
import { sequencePlan, boutDuration, minDelay, maxDelay, type MotorBout } from './protocol'
import { trialSchema, configSchema, type Config, type RecordRow } from './schema'
function summarize(b: MotorBout) {
  let correct = 0,
    errors = 0
  for (let i = 0; i < b.keys.length; i++) {
    if (b.keys[i][1] !== b.sequence[i % 5]) errors++
  }
  for (let i = 0; i + 5 <= b.keys.length; i += 5)
    if (
      b.keys
        .slice(i, i + 5)
        .map((k) => k[1])
        .join('') === b.sequence
    )
      correct++
  return { correct, errors, keys: b.keys.length }
}
export function score({
  config,
  randomSeed,
  trials,
}: {
  config: Config
  randomSeed?: string
  trials: ScoringTrial<RecordRow>[]
}) {
  if (!configSchema.safeParse(config).success || !randomSeed || trials.length !== 2)
    reject('训练与复测记录必须配对')
  const rows = trials.map((t, i) => {
    const row = trialSchema.parse(t.payload),
      plan = sequencePlan(randomSeed!, row.visit, config.boutsPerVisit)
    if (
      t.trialIndex !== i ||
      row.visit !== i + 1 ||
      (!i && (row.intervalMs !== null || row.status === 'no_return')) ||
      (row.status === 'no_return' && (row.bouts.length || row.intervalMs !== null))
    )
      reject('访次或延迟来源不符')
    if (row.status === 'complete' && row.bouts.length !== plan.length) reject('完整访次缺少时段')
    for (const [j, b] of row.bouts.entries()) {
      if (
        b.sequence !== plan[j] ||
        !increasing(b.keys.map((k) => k[0])) ||
        b.keys.some((k) => k[0] > b.elapsed)
      )
        reject('序列或按键次序不符')
    }
    return row
  })
  const valid = rows.map(
    (r) =>
      r.status === 'complete' &&
      r.bouts.every((b) => b.elapsed >= boutDuration && b.elapsed <= boutDuration + 500),
  )
  const first = valid[0] ? rows[0].bouts.map(summarize) : [],
    interval = rows[1].intervalMs
  const paired = valid[0] && valid[1] && interval !== null && interval >= minDelay && interval <= maxDelay
  const follow = paired ? rows[1].bouts.map(summarize) : [],
    trained = follow.filter((_, i) => i % 4 === 0 || i % 4 === 3),
    novel = follow.filter((_, i) => i % 4 === 1 || i % 4 === 2)
  const rate = (a: ReturnType<typeof summarize>[]) => {
    const count = a.reduce((s, b) => s + b.keys, 0)
    return count ? a.reduce((s, b) => s + b.errors, 0) / count : null
  }
  return result(
    {
      initialCorrect: first[0]?.correct ?? null,
      finalTrainingCorrect: first[first.length - 1]?.correct ?? null,
      trainingGain: first.length ? first[first.length - 1].correct - first[0].correct : null,
      returnTrainedCorrect: mean(trained.map((b) => b.correct)),
      returnNovelCorrect: mean(novel.map((b) => b.correct)),
      retentionChange: paired ? follow[0].correct - first[first.length - 1].correct : null,
      transferDifference: paired
        ? mean(trained.map((b) => b.correct))! - mean(novel.map((b) => b.correct))!
        : null,
      trainingErrorRate: rate(first),
      returnErrorRate: rate(follow),
      intervalHours: paired ? interval! / 3600000 : null,
    },
    Number(valid[0]) + Number(paired),
    2 - Number(valid[0]) - Number(paired),
  )
}
