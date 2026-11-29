import { CognitiveScoringInputError, type CognitiveScoreResult, type ScoringTrial } from '../../cognitive.types'
import { median } from '../../scoring/signal-detection'
import { plan, answer } from './protocol'
import { trialSchema, timingUsable, type Config, type RecordRow } from './schema'
export function score({
  config,
  randomSeed,
  trials,
}: {
  config: Config
  randomSeed?: string
  trials: ScoringTrial<RecordRow>[]
}): CognitiveScoreResult {
  if (!randomSeed || trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError('正式试次数或随机种子与冻结设置不符')
  const scheduled = plan(randomSeed, config.totalTrials)
  let answeredCount = 0,
    errorCount = 0,
    omissionCount = 0,
    prematureCount = 0,
    interruptedCount = 0,
    timingExcluded = 0
  const inputs = new Set<string>()
  const cells = new Map<string, { warned: number[]; unwarned: number[] }>()
  const times = { warned: [] as number[], unwarned: [] as number[] }
  const omissions = { warned: 0, unwarned: 0 },
    errors = { warned: 0, unwarned: 0 },
    answered = { warned: 0, unwarned: 0 }
  for (const [index, trial] of trials.entries()) {
    const parsed = trialSchema.safeParse(trial.payload),
      item = scheduled[index]
    if (trial.trialIndex !== index || !parsed.success) throw new CognitiveScoringInputError('正式试次结构或顺序错误')
    const row = parsed.data
    if (
      row.warning !== item.warning ||
      row.direction !== item.direction ||
      row.fixMs !== item.fixMs ||
      row.gapMs !== item.gapMs
    )
      throw new CognitiveScoringInputError('刺激和冻结种子不匹配')
    if (row.interrupted) {
      interruptedCount++
      continue
    }
    if (!timingUsable(item, row)) {
      timingExcluded++
      continue
    }
    if (row.premature || (row.rtMs !== null && row.rtMs < 150)) {
      prematureCount++
      continue
    }
    const group = item.warning ? 'warned' : 'unwarned'
    if (row.choice === null) {
      omissionCount++
      omissions[group]++
      continue
    }
    answeredCount++
    const correct = row.choice === answer(item)
    if (!correct) errorCount++
    answered[group]++
    if (!correct) {
      errors[group]++
      continue
    }
    inputs.add(row.input!)
    const cellKey = [item.direction, item.fixMs, item.gapMs].join('/')
    const cell = cells.get(cellKey) ?? { warned: [], unwarned: [] }
    cell[group].push(row.rtMs!)
    times[group].push(row.rtMs!)
    cells.set(cellKey, cell)
  }
  const diffs: number[] = []
  for (const cell of cells.values())
    if (cell.warned.length && cell.unwarned.length) diffs.push(median(cell.unwarned)! - median(cell.warned)!)
  const mixedInput = inputs.size > 1
  const lowAccuracy = answeredCount === 0 || (answeredCount - errorCount) / answeredCount <= 0.5
  const insufficientPairs = diffs.length < 6
  const alertingBenefitMs = mixedInput || lowAccuracy || insufficientPairs ? null : median(diffs)
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      alertingBenefitMs,
      matchedCells: diffs.length,
      warnedMedianMs: median(times.warned),
      unwarnedMedianMs: median(times.unwarned),
      warnedOmissions: omissions.warned,
      unwarnedOmissions: omissions.unwarned,
      warnedErrors: errors.warned,
      unwarnedErrors: errors.unwarned,
      warnedAnswered: answered.warned,
      unwarnedAnswered: answered.unwarned,
      answeredCount,
      errorCount,
      omissionCount,
      prematureCount,
      interruptedCount,
      timingExcluded,
    },
    qualityFlags: {
      noUsableResponses: !answeredCount,
      mixedInput,
      lowAccuracy,
      insufficientPairs,
      hasExclusions: !!(interruptedCount + timingExcluded + prematureCount),
      hasOmissions: omissionCount > 0,
    },
  }
}
