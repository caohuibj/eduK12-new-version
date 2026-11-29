import { type ScoringTrial, CognitiveScoringInputError } from '../../cognitive.types'
import { configSchema, trialSchema, type Config, type RecordRow } from './schema'
import { grid, itemOrder } from './protocol'
export function score({
  config,
  randomSeed,
  trials,
}: {
  config: Config
  randomSeed?: string
  trials: ScoringTrial<RecordRow>[]
}) {
  if (!randomSeed || !configSchema.safeParse(config).success || trials.length !== config.totalTrials)
    throw new CognitiveScoringInputError('命名页数、配置或种子不符')
  const order = itemOrder(randomSeed)
  let validSheets = 0,
    interrupted = 0,
    uncertain = 0,
    elapsedMs = 0,
    firstCorrect = 0,
    selfCorrected = 0,
    errors = 0,
    omitted = 0
  trials.forEach((t, i) => {
    const row = trialSchema.parse(t.payload),
      layout = grid(randomSeed, order[i])
    if (t.trialIndex !== i || row.item !== order[i] || row.icons.some((name, j) => name !== layout[j]))
      throw new CognitiveScoringInputError('图版或逐格顺序不符')
    if (row.status === 'interrupted') {
      if (row.marks.length) throw new CognitiveScoringInputError('中断图版不应提交完整评分')
      interrupted++
      return
    }
    if (row.marks.length !== 30 || row.elapsedMs <= 0)
      throw new CognitiveScoringInputError('命名时间和逐格记录不完整')
    if (row.marks.includes('uncertain')) {
      uncertain++
      return
    }
    validSheets++
    elapsedMs += row.elapsedMs
    firstCorrect += row.marks.filter((m) => m === 'correct').length
    selfCorrected += row.marks.filter((m) => m === 'corrected').length
    errors += row.marks.filter((m) => m === 'error').length
    omitted += row.marks.filter((m) => m === 'omitted').length
  })
  return {
    score: 0,
    showProductIndex: false,
    metrics: {
      validSheets,
      interrupted,
      uncertain,
      elapsedMs: validSheets ? elapsedMs : null,
      firstCorrect,
      selfCorrected,
      errors,
      omitted,
      correctlyNamedPerSecond: validSheets ? ((firstCorrect + selfCorrected) * 1000) / elapsedMs : null,
    },
    qualityFlags: { noValid: !validSheets, excluded: interrupted + uncertain > 0 },
  }
}
