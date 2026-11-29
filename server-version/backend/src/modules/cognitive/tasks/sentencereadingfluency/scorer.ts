import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { hanCount, readingOrder, type ReadingBlock, type ReadingConfig } from './protocol'
import { readingConfigSchema, readingTrialSchema } from './schema'

function requireFact(valid: boolean, message: string): asserts valid {
  if (!valid) throw new CognitiveScoringInputError(message)
}
export function scoreReading(input: { config: ReadingConfig; trials: ScoringTrial<ReadingBlock>[]; randomSeed?: string }) {
  const checked = readingConfigSchema.safeParse(input.config)
  requireFact(checked.success, '句子默读配置与冻结协议不一致')
  const config = checked.data
  requireFact(input.trials.length === 1 && input.trials[0].trialIndex === 0, '句子默读需要一份完整的限时段记录')
  requireFact(typeof input.randomSeed === 'string' && input.randomSeed.length > 0 && input.randomSeed.length <= 256, '句子默读缺少有效的冻结种子')
  const raw = readingTrialSchema.safeParse(input.trials[0].payload)
  requireFact(raw.success, '句子默读原始记录结构无效')
  const block = raw.data
  const order = readingOrder(config.gradeBand, input.randomSeed)
  requireFact(block.gradeBand === config.gradeBand && order.length === config.itemLimit, '句子默读年级材料不匹配')
  const elapsed = block.endedAtPerfMs - block.startedAtPerfMs
  const duration = block.endReason === 'deadline' ? config.windowMs : elapsed
  requireFact(elapsed >= 0 && duration === block.responseDurationMs, '计时段起止与有效时长不符')
  const interrupted = block.endReason === 'window_blur' || block.endReason === 'visibility_lost'
  requireFact(interrupted === block.interrupted, '中断标记与结束原因不符')
  requireFact(block.endReason === 'deadline' ? elapsed >= config.windowMs : elapsed < config.windowMs, '结束原因与冻结时限不符')
  requireFact(block.rows[0].onsetMs === 0, '正式计时须自首句出现时开始')
  let correct = 0, errors = 0, correctChars = 0, errorChars = 0, skipped = 0, unfinished = 0
  let previousAction = 0
  for (const [index, row] of block.rows.entries()) {
    const item = order[index]
    requireFact(item.id === row.itemId, '句子顺序与冻结种子或年级不符')
    requireFact(row.onsetMs >= previousAction && row.onsetMs <= duration && row.onsetMs < config.windowMs, '句子呈现时间超出计时段')
    if (row.action === 'unfinished') {
      requireFact(row.actionMs === null && row.choice === null && index === block.rows.length - 1, '未作答只能是最后已呈现的一句')
      unfinished++
      continue
    }
    requireFact(row.actionMs !== null && row.actionMs >= row.onsetMs && row.actionMs <= duration && row.actionMs < config.windowMs, '拒绝时限以外或时序矛盾的作答')
    previousAction = row.actionMs
    if (row.action === 'skip') {
      requireFact(row.choice === null, '跳过不能包含真假选择')
      skipped++
      continue
    }
    requireFact(row.choice !== null, '真假判断缺少选择')
    if (row.choice === item.truth) { correct++; correctChars += hanCount(item.text) }
    else { errors++; errorChars += hanCount(item.text) }
  }
  const exhausted = block.rows.length === order.length && unfinished === 0
  requireFact(exhausted === (block.endReason === 'bank_exhausted'), '提前结束必须已经走完整套材料')
  if (exhausted) requireFact(previousAction === duration && duration > 0, '材料用尽时以末句作答时刻为终点')
  const answered = correct + errors
  const rate = (count: number) => {
    if (!answered || duration <= 0 || interrupted) return null
    const value = count * 60000 / duration
    requireFact(Number.isFinite(value), '所报计时时长无法形成有限速率')
    return value
  }
  return {
    score: 0, showProductIndex: false,
    metrics: {
      netCharactersPerMinute: rate(correctChars - errorChars), netSentencesPerMinute: rate(correct - errors),
      correctSentencesPerMinute: rate(correct), errorRate: answered && !interrupted ? errors / answered : null,
      effectiveSeconds: duration / 1000, correctCount: correct, errorCount: errors, answeredCount: answered,
      correctCharacterCount: correctChars, errorCharacterCount: errorChars, skippedCount: skipped,
      unfinishedCount: unfinished, unreachedCount: order.length - block.rows.length,
    },
    qualityFlags: { interrupted, noJudgments: answered === 0, bankExhausted: exhausted },
  }
}
