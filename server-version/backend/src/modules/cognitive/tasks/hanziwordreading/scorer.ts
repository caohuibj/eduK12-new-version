import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { formalOrder, type OralConfig, type RawOralTrial } from './protocol'
import { oralConfigSchema, oralTrialSchema } from './schema'
export function scoreOral(input: {
  config: OralConfig
  trials: ScoringTrial<RawOralTrial>[]
  randomSeed?: string
}) {
  const conf = oralConfigSchema.safeParse(input.config)
  if (!conf.success || !input.randomSeed || input.randomSeed.length > 256)
    throw new CognitiveScoringInputError('认读冻结配置或种子无效')
  const config = conf.data,
    order = formalOrder(config, input.randomSeed)
  if (input.trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError('认读需要全部 ' + config.totalTrials + ' 张正式字卡的现场记录')
  const counts = { correct: 0, self_corrected: 0, error: 0, no_response: 0, uncertain: 0 }
  const byKind = { word: { valid: 0, correct: 0 }, character: { valid: 0, correct: 0 } }
  let background: RawOralTrial['background'] | undefined
  for (const [index, t] of input.trials.entries()) {
    const data = oralTrialSchema.safeParse(t.payload),
      card = order[index]
    if (!data.success) throw new CognitiveScoringInputError('朗读主试编码无效')
    const row = data.data
    if (
      t.trialIndex !== index ||
      row.itemId !== card.id ||
      row.gradeBand !== config.gradeBand ||
      row.form !== config.form
    )
      throw new CognitiveScoringInputError('朗读记录与冻结字表不匹配')
    if (row.acceptedReading !== null && row.acceptedReading >= card.readings.length)
      throw new CognitiveScoringInputError('该字卡没有此项可接受读音')
    if (
      background &&
      (row.background.mandarinExposure !== background.mandarinExposure ||
        row.background.priorForm !== background.priorForm)
    )
      throw new CognitiveScoringInputError('同一认读过程的背景记录发生改变')
    background = row.background
    counts[row.outcome]++
    if (row.outcome !== 'uncertain') {
      byKind[card.kind].valid++
      if (row.outcome === 'correct' || row.outcome === 'self_corrected') byKind[card.kind].correct++
    }
  }
  const countable = order.length - counts.uncertain,
    correct = counts.correct + counts.self_corrected
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      acceptedRate: countable && correct + counts.error > 0 ? correct / countable : null,
      acceptedCount: correct,
      firstCorrectCount: counts.correct,
      selfCorrectedCount: counts.self_corrected,
      errorCount: counts.error,
      noResponseCount: counts.no_response,
      uncertainCount: counts.uncertain,
      countableCount: countable,
      characterCorrect: byKind.character.correct,
      characterDenominator: byKind.character.valid,
      wordCorrect: byKind.word.correct,
      wordDenominator: byKind.word.valid,
    },
    qualityFlags: {
      noOralResponses: correct + counts.error === 0,
      uncertainRatings: counts.uncertain > 0,
      previouslyExposed: background!.priorForm === 'seen',
    },
  }
}
