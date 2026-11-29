import { z } from 'zod'
import { CognitiveScoringInputError, type ScoringTrial } from '../cognitive.types'
import { accepted, stimulusOf, type Activity } from './protocol'
export function configFor(material: string) {
  return z
    .object({
      totalTrials: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      stimulusSetVersion: z.literal(material),
      report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
    })
    .strict()
}
export type Config = z.infer<ReturnType<typeof configFor>>
const time = z.number().finite().nonnegative()
const event = z
  .object({
    id: z.string().min(1).max(80),
    stimulus: z.string().min(2).max(3500),
    value: z.string().max(32),
    shown: time,
    responded: time.nullable(),
    ended: time,
    interrupted: z.boolean(),
  })
  .strict()
export const trialSchema = z
  .object({ block: z.number().int().min(0).max(2), events: z.array(event).min(1).max(180) })
  .strict()
export type RecordRow = z.infer<typeof trialSchema>
type Summary = Record<string, number | null>
export function blockScorer<T>(material: string, activity: Activity<T>, summarize: (blocks: T[]) => Summary) {
  return ({
    config,
    randomSeed,
    trials,
  }: {
    config: Config
    randomSeed?: string
    trials: ScoringTrial<RecordRow>[]
  }) => {
    if (!randomSeed || config.stimulusSetVersion !== material || trials.length !== config.totalTrials)
      throw new CognitiveScoringInputError('区组数、版本或种子不符')
    const valid: T[] = []
    for (const [i, t] of trials.entries()) {
      const row = trialSchema.parse(t.payload)
      if (t.trialIndex !== i || row.block !== i) throw new CognitiveScoringInputError('区组顺序错误')
      // A resumed block may start in a new document with a new performance clock.
      let previousEnd = 0
      const program = activity(randomSeed, i, false)
      let step = program.next(),
        usable = true
      for (const e of row.events) {
        if (
          step.done ||
          e.id !== step.value.id ||
          e.stimulus !== stimulusOf(step.value) ||
          !accepted(step.value, e.value)
        )
          throw new CognitiveScoringInputError('步骤或选项与冻结协议不符')
        const p = step.value,
          span = e.ended - e.shown
        if (
          e.shown < previousEnd ||
          span < 0 ||
          (e.responded !== null && (e.responded < e.shown || e.responded > e.ended))
        )
          throw new CognitiveScoringInputError('步骤时钟顺序错误')
        const auto = !!p.duration && (!p.options || e.value === '')
        if (
          auto !== (e.responded === null) ||
          (p.duration && e.responded !== null && e.responded - e.shown > p.duration)
        )
          throw new CognitiveScoringInputError('反应与时限不符')
        if (e.interrupted || (p.duration && (span < p.duration - 25 || span > p.duration + 300))) usable = false
        if (p.clip && e.value === 'heard' && span < p.clip.ms - 180) usable = false
        previousEnd = e.ended
        step = program.next(e.value)
      }
      if (!step.done) throw new CognitiveScoringInputError('区组尚未完成')
      if (usable) valid.push(step.value)
    }
    const measures = summarize(valid)
    return {
      score: 0,
      showProductIndex: false,
      metrics: { ...measures, validBlocks: valid.length, excludedBlocks: trials.length - valid.length },
      qualityFlags: {
        noValid: valid.length === 0,
        excluded: valid.length < trials.length,
        sparse: Object.values(measures).some((v) => v === null),
      },
    }
  }
}
