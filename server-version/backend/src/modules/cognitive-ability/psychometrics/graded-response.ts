import { GridPosterior, type EapEstimate } from './irt'

export interface GradedResponseItem {
  itemId: string
  familyId: string
  contentGroup: string
  a: number
  /** Increasing boundary between adjacent rubric categories, on the theta scale. */
  thresholds: readonly number[]
}

export interface GradedResponseTrial {
  itemId: string
  category: number | null
}

const softplus = (value: number) => Math.max(value, 0) + Math.log1p(Math.exp(-Math.abs(value)))

export function validateGradedResponseItems(items: readonly GradedResponseItem[]): ReadonlyMap<string, GradedResponseItem> {
  if (!items.length) throw new Error('EMPTY_CALIBRATION')
  const byId = new Map<string, GradedResponseItem>()
  for (const item of items) {
    if (!item.itemId || !item.familyId || !item.contentGroup || !Number.isFinite(item.a) || item.a <= 0 ||
      item.thresholds.length < 2 || item.thresholds.length > 20 ||
      item.thresholds.some((threshold, index, thresholds) =>
        !Number.isFinite(threshold) || !Number.isFinite(item.a * (4 + Math.abs(threshold))) ||
        (index > 0 && threshold <= thresholds[index - 1]))) throw new Error('INVALID_ORDERED_THRESHOLDS')
    if (byId.has(item.itemId)) throw new Error('DUPLICATE_CALIBRATION_ITEM')
    byId.set(item.itemId, item)
  }
  return byId
}

function logCategoryProbability(item: GradedResponseItem, category: number, theta: number): number {
  const { a, thresholds } = item
  if (category === 0) return -softplus(a * (theta - thresholds[0]))
  const lower = a * (theta - thresholds[category - 1])
  if (category === thresholds.length) return -softplus(-lower)
  const upper = a * (theta - thresholds[category])
  // S(lower)-S(upper), expressed in log space without subtracting nearby
  // sigmoid values, especially important at tightly spaced thresholds.
  return -softplus(-lower) - softplus(upper) + Math.log(-Math.expm1(a * (thresholds[category - 1] - thresholds[category])))
}

export function estimateGradedResponseEap(
  items: readonly GradedResponseItem[], trials: readonly GradedResponseTrial[],
): EapEstimate {
  const byId = validateGradedResponseItems(items)
  const posterior = new GridPosterior()
  for (const trial of trials) {
    const item = byId.get(trial.itemId)
    if (!item) throw new Error('UNKNOWN_CALIBRATED_ITEM')
    const category = trial.category
    if (category !== null && (!Number.isSafeInteger(category) || category < 0 || category > item.thresholds.length)) {
      throw new Error('INVALID_RUBRIC_CATEGORY')
    }
    posterior.observe(trial.itemId, category === null ? null : theta => logCategoryProbability(item, category, theta))
  }
  return posterior.estimate()
}
