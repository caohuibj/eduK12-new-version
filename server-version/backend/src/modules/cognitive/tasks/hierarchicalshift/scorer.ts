import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { blockSize, cueMs, formalPlan, minimumRtMs, required, windowMs } from './protocol'
import { trialSchema, type Trial, type Config } from './schema'
export const conditions = ['globalRepeat', 'globalSwitch', 'localRepeat', 'localSwitch'] as const
type Condition = (typeof conditions)[number]
const emptyCell = () => ({
  valid: 0,
  answered: 0,
  correct: 0,
  ms: [[] as number[], [] as number[]],
  inputs: new Set<string>(),
})
const median = (list: number[]) => {
  const n = list.length,
    v = [...list].sort((a, b) => a - b)
  return (v[(n - 1) >> 1] + v[n >> 1]) / 2
}
export function score({
  config,
  trials,
  randomSeed,
}: {
  config: Config
  trials: ScoringTrial<Trial>[]
  randomSeed?: string
}) {
  if (!randomSeed || trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError('缺少冻结种子或正式记录数不符')
  const items = formalPlan(randomSeed, config.totalTrials)
  const cells = Object.fromEntries(conditions.map((key) => [key, emptyCell()])) as Record<
    Condition,
    ReturnType<typeof emptyCell>
  >
  let priorOK = false,
    priorExcluded = 0,
    interruptions = 0,
    early = 0,
    timingFailures = 0,
    omissions = 0
  for (let i = 0; i < trials.length; i++) {
    const parsed = trialSchema.safeParse(trials[i].payload),
      item = items[i]
    if (!parsed.success || trials[i].trialIndex !== i || parsed.data.itemId !== item.id)
      throw new CognitiveScoringInputError('层级图形记录与冻结顺序或时序不符')
    const r = parsed.data
    // A short unanswered window cannot substantiate an omission. A delayed cue can alter preparation.
    const deviated =
      Math.abs(r.cueOffMs - r.cueOnMs - cueMs) > 100 ||
      r.targetOnMs - r.cueOffMs > 100 ||
      (r.choice === null && r.targetOffMs - r.targetOnMs < windowMs - 2)
    const tooEarly = r.premature || (r.rtMs !== null && r.rtMs < minimumRtMs)
    interruptions += Number(r.interrupted)
    early += Number(tooEarly)
    timingFailures += Number(deviated)
    const valid = !r.interrupted && !tooEarly && !deviated
    if (valid && r.choice === null) omissions++
    const correct = valid && r.choice === required(item)
    if (i % blockSize !== 0) {
      if (!priorOK) priorExcluded++
      else if (valid) {
        const prev = items[i - 1],
          key = (item.level + (prev.level === item.level ? 'Repeat' : 'Switch')) as Condition,
          cell = cells[key]
        cell.valid++
        if (r.choice !== null) cell.answered++
        if (correct && r.input && r.rtMs !== null) {
          cell.correct++
          cell.ms[Number(required(item) === required(prev))].push(r.rtMs)
          cell.inputs.add(r.input)
        }
      }
    }
    priorOK = correct
  }
  const cost = (a: ReturnType<typeof emptyCell>, b: ReturnType<typeof emptyCell>) => {
    if (new Set([...a.inputs, ...b.inputs]).size !== 1 || [...a.ms, ...b.ms].some((v) => v.length < 2))
      return null
    return (median(a.ms[0]) - median(b.ms[0]) + (median(a.ms[1]) - median(b.ms[1]))) / 2
  }
  const toGlobalCostMs = cost(cells.globalSwitch, cells.globalRepeat),
    toLocalCostMs = cost(cells.localSwitch, cells.localRepeat)
  const metrics: Record<string, number | null> = {
    toGlobalCostMs,
    toLocalCostMs,
    priorExcluded,
    interruptions,
    early,
    timingFailures,
    omissions,
  }
  for (const key of conditions) {
    const c = cells[key]
    metrics[key + 'Accuracy'] = c.answered ? c.correct / c.valid : null
    metrics[key + 'Valid'] = c.valid
    metrics[key + 'Correct'] = c.correct
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: {
      noUsable: conditions.every((k) => cells[k].answered === 0),
      globalCostMissing: toGlobalCostMs === null,
      localCostMissing: toLocalCostMs === null,
      interrupted: interruptions > 0,
      previousUnavailable: priorExcluded > 0,
      timingLimited: early > 0 || timingFailures > 0,
    },
  }
}
