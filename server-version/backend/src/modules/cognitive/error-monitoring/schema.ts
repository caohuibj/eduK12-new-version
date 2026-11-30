import { z } from 'zod'
import { CognitiveScoringInputError, type ScoringTrial } from '../cognitive.types'
import { materialVersion, ratingWindow, responseWindow, schedule, type MonitoringTask } from './protocol'
const ms = z.number().finite().nonnegative()
const side = z.union([z.literal(0), z.literal(1)])
export function configuration(task: MonitoringTask) {
  return z
    .object({
      totalTrials: z.union([z.literal(32), z.literal(96), z.literal(192)]),
      stimulusSetVersion: z.literal(materialVersion(task)),
      report: z.object({ reportVersion: z.literal('3.0.0'), referenceMode: z.literal('none') }).strict(),
    })
    .strict()
}
export type Config = z.infer<ReturnType<typeof configuration>>
const arrow = z
  .object({
    center: side,
    congruent: z.boolean(),
    startMs: ms,
    cueOnMs: ms,
    cueOffMs: ms,
    targetOnMs: ms,
    targetOffMs: ms,
    choice: side.nullable(),
    input: z.enum(['keyboard', 'pointer', 'touch']).nullable(),
    rtMs: ms.lt(responseWindow).nullable(),
    premature: z.boolean(),
    interrupted: z.boolean(),
  })
  .strict()
type RawArrow = z.infer<typeof arrow>
function validClock(r: RawArrow) {
  return (
    r.cueOnMs <= r.cueOffMs &&
    r.cueOffMs === r.targetOnMs &&
    r.targetOnMs <= r.targetOffMs &&
    (r.choice === null) === (r.input === null) &&
    (r.choice === null) === (r.rtMs === null) &&
    (r.rtMs === null || r.rtMs <= r.targetOffMs - r.targetOnMs + 0.01)
  )
}
export const arrowSchema = arrow.refine(validClock, '箭头呈现或反应时钟不一致')
export const rating = z
  .object({
    startMs: ms,
    stopMs: ms,
    choice: z.enum(['error', 'correct', 'unsure']).nullable(),
    interrupted: z.boolean(),
  })
  .strict()
  .refine(
    (r) =>
      r.stopMs >= r.startMs &&
      (r.choice === null
        ? r.interrupted || r.stopMs - r.startMs >= ratingWindow - 1
        : r.stopMs - r.startMs <= ratingWindow),
    '觉察时间有误',
  )
export const awarenessSchema = arrow
  .extend({ rating: rating.nullable() })
  .strict()
  .refine(validClock, '箭头呈现或反应时钟不一致')
  .refine(
    (r) =>
      (r.choice === null) === (r.rating === null) &&
      (!r.rating || r.rating.startMs + 0.01 >= r.startMs + r.targetOffMs),
    '觉察须在方向反应结束后记录',
  )
export type Observation = z.infer<typeof arrowSchema>
export type AwarenessObservation = z.infer<typeof awarenessSchema>
export function checkedRows<T extends Observation>(
  task: MonitoringTask,
  config: Config,
  seed: string | undefined,
  trials: ScoringTrial<T>[],
  schema: { parse: (raw: unknown) => T },
) {
  if (!seed || config.stimulusSetVersion !== materialVersion(task) || trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError('正式记录数、种子或材料版本与冻结配置不符')
  const items = schedule(task, seed, config.totalTrials)
  let lastStop = 0
  return trials.map((trial, i) => {
    const row = schema.parse(trial.payload)
    if (
      trial.trialIndex !== i ||
      row.center !== items[i].center ||
      row.congruent !== items[i].congruent ||
      row.startMs < lastStop
    )
      throw new CognitiveScoringInputError('正式顺序、材料或试次起止不符')
    lastStop = (row as Partial<AwarenessObservation>).rating?.stopMs ?? row.startMs + row.targetOffMs
    return row
  })
}
export function outcome(row: Observation) {
  if (row.interrupted || row.premature || (row.rtMs !== null && row.rtMs < 150)) return 'excluded'
  const duration = row.targetOffMs - row.targetOnMs
  if (
    Math.abs(row.cueOnMs - 200) > 100 ||
    Math.abs(row.cueOffMs - row.cueOnMs - 120) > 100 ||
    Math.abs(duration - (row.rtMs ?? responseWindow)) > 100
  )
    return 'excluded'
  if (row.choice === null) return 'omitted'
  return row.choice === row.center ? 'correct' : 'error'
}
export const minObservations = 4
export interface ScoreInput<T extends Observation> {
  config: Config
  trials: ScoringTrial<T>[]
  randomSeed?: string
}
