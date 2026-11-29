import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { baselineCount, fillerNumbers, plan } from './protocol'
import { trialSchema, type Config, type Trial } from './schema'
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b),
    mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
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
    throw new CognitiveScoringInputError('正式记录数或种子与冻结计划不匹配')
  const { cards, target } = plan(randomSeed, config.totalTrials)
  let hits = 0,
    targets = 0,
    falseAlarms = 0,
    nontargets = 0,
    intentionAnswers = 0,
    interruptions = 0
  let probeInterrupted = false,
    retentionInterrupted = false,
    retentionMs = 0,
    fillerCorrect = 0,
    remembered: number | null = null
  const baseline: number[] = [],
    ongoing: number[] = [],
    inputs = new Set<string>()
  for (const [i, trial] of trials.entries()) {
    const parsed = trialSchema.safeParse(trial.payload)
    if (!parsed.success || i !== trial.trialIndex)
      throw new CognitiveScoringInputError('前瞻记忆记录结构或试次顺序不正确')
    const row = parsed.data
    if (row.kind === 'probe') {
      if (i !== cards.length) throw new CognitiveScoringInputError('指令再认须在最后')
      probeInterrupted = row.interrupted
      if (!row.interrupted) remembered = Number(row.badge === target && row.action === '特别键')
      continue
    }
    const card = cards[i]
    if (!card || card.id !== row.id || (row.retention !== null) !== (i === baselineCount(config.totalTrials)))
      throw new CognitiveScoringInputError('刺激或意图保持阶段与冻结计划不一致')
    if (card.period === 'baseline' && row.action === '特别键')
      throw new CognitiveScoringInputError('基线只允许形状分类')
    if (row.retention) {
      retentionMs = row.retention.elapsedMs
      retentionInterrupted = row.retention.interrupted
      fillerCorrect = row.retention.fillerAnswers.filter(
        (answer, j) => answer === (fillerNumbers[j] % 2 ? '单数' : '双数'),
      ).length
    }
    if (row.interrupted) {
      interruptions++
      continue
    }
    if (card.period === 'intention') {
      if (row.action !== null) intentionAnswers++
      if (card.badge === target) {
        targets++
        if (row.action === '特别键') hits++
      } else {
        nontargets++
        if (row.action === '特别键') falseAlarms++
      }
    }
    const rt = row.ended - row.onset
    if (card.badge !== target && row.action === card.shape && row.input && rt >= 150) {
      const times = card.period === 'baseline' ? baseline : ongoing
      times.push(rt)
      inputs.add(row.input)
    }
  }
  const comparable = baseline.length >= 4 && ongoing.length >= 4 && inputs.size === 1 && !retentionInterrupted
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      hitRate: intentionAnswers && targets && !retentionInterrupted ? hits / targets : null,
      falseAlarmRate:
        intentionAnswers && nontargets && !retentionInterrupted ? falseAlarms / nontargets : null,
      costMs: comparable ? median(ongoing) - median(baseline) : null,
      hits,
      targets,
      falseAlarms,
      nontargets,
      baselineCorrect: baseline.length,
      ongoingCorrect: ongoing.length,
      remembered,
      retentionMs,
      fillerCorrect,
      interruptions,
    },
    qualityFlags: {
      noUsable: intentionAnswers === 0,
      sparseTargets: targets < 3,
      interrupted: interruptions > 0 || retentionInterrupted || probeInterrupted,
      retentionInterrupted,
      costUnavailable: !comparable,
      instructionNotConfirmed: remembered !== 1,
    },
  }
}
