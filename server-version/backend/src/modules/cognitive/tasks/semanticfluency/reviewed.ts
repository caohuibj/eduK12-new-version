import { z } from 'zod'
import { CognitiveScoringInputError, type ScoringTrial } from '../../cognitive.types'
import { semanticfluencyConfigSchema } from '../../schemas/semanticfluency.config'
import { semanticfluencyTrialSchema, type SemanticfluencyTrial } from '../../schemas/semanticfluency.trial'
import { normalizeFluencyResponse } from '../../scoring/semanticfluency.v1'
import { metric } from '../../task-primitives'
import { SEMANTICFLUENCY_BANKS, reviewedAnimalAdditions, reviewedBankMeta } from './bank'
import { semanticfluencyRegistryMeta } from './definitions'
import { buildSemanticfluencyRounds } from './prng'

export const reviewedConfig = semanticfluencyConfigSchema.extend({
  stimulusSetVersion: z.literal(reviewedBankMeta.stimulusSetVersion),
  totalTrials: z.number().int().min(1).max(8),
  durationMs: z.literal(45000),
})
export const reviewedTrial = semanticfluencyTrialSchema.extend({
  responses: z.array(z.string().max(30)).max(128),
})
const bank = {
  animals: new Set([...SEMANTICFLUENCY_BANKS.animals, ...reviewedAnimalAdditions].map(normalizeFluencyResponse)),
  fruits: new Set(SEMANTICFLUENCY_BANKS.fruits.map(normalizeFluencyResponse)),
}
export type PendingWord = { category: SemanticfluencyTrial['category']; word: string; count: number }
export function classifyWords(rounds: SemanticfluencyTrial[]) {
  const pending = new Map<string, PendingWord>()
  let matched = 0,
    duplicates = 0,
    validRounds = 0
  for (const round of rounds) {
    if (round.interrupted) continue
    validRounds++
    const seen = new Set<string>()
    for (const raw of round.responses) {
      const word = normalizeFluencyResponse(raw)
      if (!word) continue
      if (seen.has(word)) {
        duplicates++
        continue
      }
      seen.add(word)
      if (bank[round.category].has(word)) {
        matched++
        continue
      }
      const key = round.category + ':' + word
      const term = pending.get(key)
      if (term) term.count++
      else pending.set(key, { category: round.category, word, count: 1 })
    }
  }
  return { matched, duplicates, validRounds, pending: [...pending.values()] }
}

export function scoreReviewed(input: {
  config: z.infer<typeof reviewedConfig>
  randomSeed?: string
  trials: ScoringTrial<SemanticfluencyTrial>[]
}) {
  if (!input.randomSeed || input.trials.length !== input.config.totalTrials)
    throw new CognitiveScoringInputError('类别流畅性正式轮次不完整')
  const planned = buildSemanticfluencyRounds(input.randomSeed, input.config.totalTrials)
  const rounds = input.trials.map((trial, i) => {
    if (trial.trialIndex !== i || trial.payload.category !== planned[i].category)
      throw new CognitiveScoringInputError('类别与冻结的正式轮次不符')
    return trial.payload
  })
  const { matched, duplicates, validRounds, pending: terms } = classifyWords(rounds)
  const pending = terms.reduce((sum, t) => sum + t.count, 0)
  return {
    score: 0,
    showProductIndex: false,
    metrics: { matched, pending, duplicates, validRounds },
    qualityFlags: {
      noValid: !validRounds,
      pendingReview: pending > 0,
      interrupted: validRounds < rounds.length,
    },
  }
}

const count = (key: string, label: string, primary = false) =>
  metric(key, label, 'verbal_fluency', 'count', 'descriptive', primary ? 'primary' : 'secondary')
export const reviewedMeta = {
  ...semanticfluencyRegistryMeta,
  metricDefinitionVersion: '1.1.0',
  qualityDefinitionVersion: '1.1.0',
  reportDefinitionVersion: '1.1.0',
  metricDefinitions: {
    matched: count('matched', '词库确认词数', true),
    pending: count('pending', '待复核词数', true),
    duplicates: count('duplicates', '轮内重复次数'),
    validRounds: count('validRounds', '有效轮数'),
  },
  qualityDefinitions: {
    noValid: { key: 'noValid', label: '无可计分轮次', description: '所有轮次均中断。' },
    pendingReview: { key: 'pendingReview', label: '有词待核', description: '未匹配的回答保留供主试核定。' },
    interrupted: { key: 'interrupted', label: '轮次中断', description: '中断轮次中输入的词不参与统计。' },
  },
  reportDefinition: {
    title: '类别语义流畅性',
    headlineMetric: 'matched',
    primaryMetrics: ['matched', 'pending'],
    secondaryMetrics: ['duplicates', 'validRounds'],
    practicalTips: [],
    showProductIndex: false,
    disclaimer: '词库确认数是已知下限。待核词按实际类别复核，描述本次表现。',
  },
}
