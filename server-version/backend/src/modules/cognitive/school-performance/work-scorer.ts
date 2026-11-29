import { z } from 'zod'
import { CognitiveScoringInputError, type ScoringTrial } from '../cognitive.types'
import { schoolConfig, type SchoolTask } from './config'
import { workBank, promptOrder } from './work-bank'
export type WorkKey = keyof typeof workBank
const grade = z.number().int().min(0).max(3)
const idea = z.discriminatedUnion('decision', [
  z
    .object({
      decision: z.literal('valid'),
      category: z.string().trim().min(1).max(20),
      novelty: z.number().int().min(0).max(2),
    })
    .strict(),
  z.object({ decision: z.enum(['duplicate', 'off_topic', 'infeasible']) }).strict(),
])
const rater = z
  .object({
    code: z.string().regex(/^[A-Za-z0-9-]{2,16}$/),
    scores: z.tuple([grade, grade, grade]).optional(),
    ideas: z.array(idea).max(30).optional(),
  })
  .strict()
export const workTrial = z
  .object({
    item: z.number().int().min(1).max(3),
    mode: z.string().max(32),
    status: z.enum(['rated', 'interrupted', 'no_response']),
    sample: z.string().max(2200),
    elapsedMs: z.number().finite().min(0).max(14400000),
    ratings: z.array(rater).max(2),
  })
  .strict()
export type WorkRow = z.infer<typeof workTrial>
export type WorkConfig = z.infer<ReturnType<typeof schoolConfig>>
function fail(reason: string): never {
  throw new CognitiveScoringInputError(reason)
}
function values(key: WorkKey, rating: WorkRow['ratings'][number], lines: number) {
  if (key !== 'alternativeuses') {
    if (!rating.scores || rating.ideas) fail('评分维度不符')
    return [...rating.scores]
  }
  if (!rating.ideas || rating.scores || rating.ideas.length !== lines) fail('逐条想法与评分不对应')
  const valid = rating.ideas.filter((x) => x.decision === 'valid')
  return [
    valid.length,
    new Set(valid.map((x) => x.category)).size,
    valid.length ? valid.reduce((n, x) => n + x.novelty, 0) / valid.length : null,
  ]
}
export function workScorer(key: WorkKey) {
  return ({
    config,
    randomSeed,
    trials,
  }: {
    config: WorkConfig
    randomSeed?: string
    trials: ScoringTrial<WorkRow>[]
  }) => {
    if (
      !randomSeed ||
      !schoolConfig(key as SchoolTask).safeParse(config).success ||
      trials.length !== config.totalTrials
    )
      fail('版本、种子或作品数不符')
    const dimensions = workBank[key].dims.map((d) => d[0]),
      sums = [0, 0, 0],
      denom = [0, 0, 0]
    let rated = 0,
      interrupted = 0,
      empty = 0,
      agreements = 0,
      compared = 0,
      disputed = 0
    const order = promptOrder(key, randomSeed)
    trials.forEach((trial, index) => {
      const row = workTrial.parse(trial.payload)
      if (
        trial.trialIndex !== index ||
        row.item !== order[index] ||
        !(workBank[key].mode as readonly string[]).includes(row.mode)
      )
        fail('作品、顺序或作答方式不符')
      if (
        row.status !== 'interrupted' &&
        key === 'alternativeuses' &&
        (row.elapsedMs < 119500 || row.elapsedMs > 123000)
      )
        fail('生成时段与固定时间预算不符')
      if (row.status !== 'rated') {
        if (row.ratings.length || row.sample) fail('排除记录不能附带已评分作品')
        if (row.status === 'interrupted') interrupted++
        else empty++
        return
      }
      const lines = row.sample
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      if (
        !lines.length ||
        row.elapsedMs <= 0 ||
        row.ratings.length !== 2 ||
        row.ratings[0].code.toUpperCase() === row.ratings[1].code.toUpperCase()
      )
        fail('完整作品和两份不同盲评记录是计分条件')
      const [a, b] = row.ratings.map((r) => values(key, r, lines.length))
      rated++
      dimensions.forEach((_, i) => {
        const first = a[i],
          second = b[i]
        if (first === null || second === null) return
        compared++
        if (first === second) agreements++
        if (Math.abs(first - second) > 1) {
          disputed++
          return
        }
        sums[i] += (first + second) / 2
        denom[i]++
      })
    })
    const metrics: Record<string, number | null> = { rated, interrupted, empty, agreements, compared, disputed }
    dimensions.forEach((name, i) => {
      metrics[name] = denom[i] ? sums[i] / denom[i] : null
      metrics[name + 'Count'] = denom[i]
    })
    return {
      score: 0,
      showProductIndex: false,
      metrics,
      qualityFlags: {
        noValid: rated === 0 || denom.every((n) => n === 0),
        excluded: interrupted + empty > 0,
        disagreement: disputed > 0,
      },
    }
  }
}
