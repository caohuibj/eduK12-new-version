import type { ScaleDefinitionV2, ScaleScoreDefinition } from '../scale-definition'
import type { ScaleCustomScorer } from '../scale-scoring'

/**
 * Standard 32-item SRQ-A and fixed-order research translations. The authors' PDF also contains a separate
 * 17-item LD form with different item keys. Never pass that form to this scorer.
 * Numeric values are endorsement scores (4 strongest, 1 weakest), not option indices.
 */
export const srqA32Dimensions = [
  { key: 'external', label: 'External regulation', weight: -2, items: [2, 6, 9, 14, 20, 24, 25, 28, 32] },
  { key: 'introjected', label: 'Introjected regulation', weight: -1, items: [1, 4, 10, 12, 17, 18, 26, 29, 31] },
  { key: 'identified', label: 'Identified regulation', weight: 1, items: [5, 8, 11, 16, 21, 23, 30] },
  { key: 'intrinsic', label: 'Intrinsic motivation', weight: 2, items: [3, 7, 13, 15, 19, 22, 27] },
] as const

export type SrqA32Key = typeof srqA32Dimensions[number]['key'] | 'rai'

/** Index 0 is item 1. Null means deliberately unanswered. Incomplete dimensions
 * are suppressed by the project's review protocol; the author provides no missing-data rule. */
export function scoreSrqA32(responses: readonly (number | null)[]): Record<SrqA32Key, number | null> {
  if (responses.length !== 32) throw new Error('Expected the 32 positions of the standard SRQ-A')
  for (const response of responses) {
    if (response !== null && (!Number.isInteger(response) || response < 1 || response > 4)) {
      throw new Error('SRQ-A responses must be 1–4 or null')
    }
  }

  const scores: Record<SrqA32Key, number | null> = {
    external: null, introjected: null, identified: null, intrinsic: null, rai: null,
  }
  let index = 0
  for (const dimension of srqA32Dimensions) {
    const values = dimension.items.map(item => responses[item - 1])
    const present = values.filter((value): value is number => value !== null)
    if (present.length !== dimension.items.length) continue
    const mean = present.reduce((sum, value) => sum + value, 0) / present.length
    scores[dimension.key] = mean
    index += mean * dimension.weight
  }
  if (srqA32Dimensions.every(dimension => scores[dimension.key] !== null)) scores.rai = index
  return scores
}

const scorerKey = 'srq_a32_en.academic_standard.1'
const itemCode = (number: number) => 'SRQA_' + String(number).padStart(2, '0')
const allItems = Array.from({ length: 32 }, (_, index) => itemCode(index + 1))
const metrics = [
  ...srqA32Dimensions.map(d => ({ key: d.key, label: d.label, items: d.items.map(itemCode), range: { min: 1, max: 4 } })),
  { key: 'rai' as const, label: 'Relative Autonomy Index', items: allItems, range: { min: -9, max: 9 } },
]

/** Item-wording-free part of a future licensed native C. The custom scorer
 * computes the signed RAI; the declared source items bind coverage and missingness. */
export const srqA32NativeScoring: ScaleDefinitionV2['scoring'] = {
  scoringVersion: '1.0.0',
  scorerKey,
  itemRules: allItems.map(code => ({ itemCode: code, transform: { type: 'identity' } })),
  defaultMissingPolicy: { type: 'complete_required' },
  scores: metrics.map((metric): ScaleScoreDefinition => ({
    key: metric.key, label: metric.label,
    type: 'dimension', direction: 'higher_is_more', canonical: true,
    displayPrecision: 2, range: metric.range,
    source: { type: 'items', aggregation: 'mean', items: metric.items.map(code => ({ itemCode: code, weight: 1 })) },
  })),
}

const nativeScorer: ScaleCustomScorer = ({ definition, itemScores }) => {
  const answers = new Map(itemScores.map(item => [item.itemCode, item.score]))
  const results = scoreSrqA32(allItems.map(code => answers.get(code) ?? null))
  const scoreDefinitions = new Map(definition.scoring.scores.map(score => [score.key, score]))
  return {
    scores: srqA32NativeScoring.scores.map((score, i) => {
      const metric = metrics[i]
      const value = results[metric.key]
      return {
        key: metric.key, type: score.type, label: scoreDefinitions.get(metric.key)?.label ?? metric.label, direction: score.direction,
        canonical: score.canonical, displayPrecision: score.displayPrecision, range: metric.range, value,
        expectedItems: metric.items, answeredItems: metric.items.filter(code => answers.has(code)),
        status: value === null ? 'not_calculable' : 'calculated', prorated: false,
      }
    }),
  }
}

/** Shared by fixed-order 32-item content versions in both languages. */
export const srqA32ScorerPlugin = { key: scorerKey, version: '1.0.0', scorer: nativeScorer }
