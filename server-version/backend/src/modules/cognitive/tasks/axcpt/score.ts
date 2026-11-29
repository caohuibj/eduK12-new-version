import { CognitiveScoringInputError, type CognitiveScoreResult, type ScoringTrial } from '../../cognitive.types'

import { plan, answer, kind, kinds } from './protocol'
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
  const conditions = Object.fromEntries(kinds.map((k) => [k, { answered: 0, target: 0, omissions: 0 }]))
  for (const [index, trial] of trials.entries()) {
    const parsed = trialSchema.safeParse(trial.payload),
      item = scheduled[index]
    if (trial.trialIndex !== index || !parsed.success) throw new CognitiveScoringInputError('正式试次结构或顺序错误')
    const row = parsed.data
    if (row.cue !== item.cue || row.probe !== item.probe) throw new CognitiveScoringInputError('刺激和冻结种子不匹配')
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
    const group = conditions[kind(item)]
    if (row.choice === null) {
      omissionCount++
      group.omissions++
      continue
    }
    answeredCount++
    const correct = row.choice === answer(item)
    if (!correct) errorCount++
    group.answered++
    if (row.choice === 0) group.target++
  }
  const metrics: CognitiveScoreResult['metrics'] = {
    answeredCount,
    errorCount,
    omissionCount,
    prematureCount,
    interruptedCount,
    timingExcluded,
  }
  let sparseConditions = false
  for (const k of kinds) {
    const tag = k.toLowerCase(),
      cell = conditions[k]
    metrics[tag + 'Answered'] = cell.answered
    metrics[tag + 'Omissions'] = cell.omissions
    metrics[k === 'AX' ? 'axHits' : tag + 'FalseAlarms'] = cell.target
    metrics[k === 'AX' ? 'axHitRate' : k === 'BX' ? 'bxFalseAlarmRate' : tag + 'ErrorRate'] =
      cell.answered >= 3 ? cell.target / cell.answered : null
    if (cell.answered < 3) sparseConditions = true
  }
  return {
    score: 0,
    showProductIndex: false,
    metrics,
    qualityFlags: {
      noUsableResponses: !answeredCount,
      sparseConditions,
      hasExclusions: !!(interruptedCount + timingExcluded + prematureCount),
      hasOmissions: omissionCount > 0,
    },
  }
}
