import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { formalPlan, minimumRtMs } from './protocol'
import { trialSchema, type Config, type Trial } from './schema'

const tally = () => ({ valid: 0, wrong: 0, missed: 0, times: [] as number[], devices: new Set<string>() })
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
export function score({ config, randomSeed, trials }: { config: Config; randomSeed?: string; trials: ScoringTrial<Trial>[] }) {
  if (!randomSeed) throw new CognitiveScoringInputError('缺少冻结种子')
  if (trials.length !== config.totalTrials) throw new CognitiveScoringInputError('正式记录数必须等于计划题数')
  const schedule = formalPlan(randomSeed, config.totalTrials)
  const rows = { 2: tally(), 4: tally() }
  let prematureCount = 0, interruptedCount = 0, timingDeviationCount = 0
  let previousEnd = 0
  for (const [i, record] of trials.entries()) {
    const trial = trialSchema.parse(record.payload)
    const expected = schedule[i]
    if (record.trialIndex !== i || trial.condition !== expected.condition || trial.target !== expected.target || trial.foreperiodMs !== expected.foreperiodMs) {
      throw new CognitiveScoringInputError('刺激或条件与冻结序列不符')
    }
    if (trial.fixationAtMs < previousEnd) throw new CognitiveScoringInputError('正式试次时钟重叠')
    previousEnd = trial.endAtMs
    const rt = trial.answer ? trial.answer.atMs - trial.targetAtMs : null
    const premature = trial.premature || (rt !== null && rt < minimumRtMs)
    const timingIssue = Math.abs(trial.targetAtMs - trial.fixationAtMs - trial.foreperiodMs) > 80
    prematureCount += Number(premature)
    interruptedCount += Number(trial.interrupted)
    timingDeviationCount += Number(timingIssue)
    if (premature || trial.interrupted || timingIssue) continue
    const row = rows[trial.condition]
    row.valid++
    if (!trial.answer) { row.missed++; continue }
    row.devices.add(trial.answer.input)
    if (trial.answer.key === expected.target) row.times.push(rt!)
    else row.wrong++
  }
  const metrics: Record<string, number | null> = { prematureCount, interruptedCount, timingDeviationCount }
  const noUsableTrials = rows[2].valid + rows[4].valid === 0
  const flags: Record<string, boolean> = { noUsableTrials, excludedTrials: rows[2].valid + rows[4].valid < config.totalTrials }
  const expected = config.totalTrials / 2
  for (const [condition, prefix] of [[2, 'two'], [4, 'four']] as const) {
    const row = rows[condition]
    const rate = row.valid ? row.times.length / row.valid : null
    const stable = row.valid >= expected * .75 && row.times.length >= 8 && rate !== null && rate > 1 / condition && row.devices.size === 1
    metrics[prefix + 'Scheduled'] = expected
    metrics[prefix + 'Valid'] = row.valid
    metrics[prefix + 'Correct'] = row.times.length
    metrics[prefix + 'Wrong'] = row.wrong
    metrics[prefix + 'Omissions'] = row.missed
    metrics[prefix + 'Accuracy'] = rate
    metrics[prefix + 'MedianRtMs'] = stable ? median(row.times) : null
    flags[prefix + 'RtUnavailable'] = !stable
  }
  const mixedInput = new Set([...rows[2].devices, ...rows[4].devices]).size > 1
  const two = metrics.twoMedianRtMs, four = metrics.fourMedianRtMs
  flags.mixedInput = mixedInput
  metrics.fourMinusTwoMs = two !== null && four !== null && !mixedInput ? four - two : null
  return { score: 0, showProductIndex: false, metrics, qualityFlags: flags }
}
