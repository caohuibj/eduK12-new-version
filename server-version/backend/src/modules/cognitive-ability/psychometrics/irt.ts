export interface TwoPlItem {
  itemId: string
  familyId: string
  contentGroup: string
  a: number
  b: number
}

export interface BinaryTrial {
  itemId: string
  response: 0 | 1 | null
}

export interface EapEstimate {
  theta: number | null
  se: number | null
  answered: number
  outsideRange: boolean
}

export const thetaGrid = Object.freeze(Array.from({ length: 161 }, (_, index) => (index - 80) / 20))
const prior = thetaGrid.map(theta => -0.5 * theta * theta)

const softplus = (value: number) => Math.max(value, 0) + Math.log1p(Math.exp(-Math.abs(value)))

export function probability2pl(item: Pick<TwoPlItem, 'a' | 'b'>, theta: number): number {
  const logit = item.a * (theta - item.b)
  return Math.exp(-softplus(-logit))
}

export function information2pl(item: TwoPlItem, theta: number): number {
  const logit = item.a * (theta - item.b)
  return item.a ** 2 * Math.exp(-softplus(-logit) - softplus(logit))
}

export function validate2plItems(items: readonly TwoPlItem[]): ReadonlyMap<string, TwoPlItem> {
  if (!items.length) throw new Error('EMPTY_CALIBRATION')
  const byId = new Map<string, TwoPlItem>()
  for (const item of items) {
    if (!item.itemId || !item.familyId || !item.contentGroup || !Number.isFinite(item.a) ||
      item.a <= 0 || !Number.isFinite(item.a ** 2) || !Number.isFinite(item.b) ||
      !Number.isFinite(item.a * (4 + Math.abs(item.b)))) {
      throw new Error('INVALID_ITEM_PARAMETER')
    }
    if (byId.has(item.itemId)) throw new Error('DUPLICATE_CALIBRATION_ITEM')
    byId.set(item.itemId, item)
  }
  return byId
}

function weightsFromLog(log: readonly number[]): Float64Array {
  let max = -Infinity
  for (const value of log) max = Math.max(max, value)
  const weights = Float64Array.from(log, value => Math.exp(value - max))
  let total = 0
  for (const weight of weights) total += weight
  if (!Number.isFinite(total) || total <= 0) throw new Error('UNDEFINED_POSTERIOR')
  for (let index = 0; index < weights.length; index++) weights[index] /= total
  return weights
}

export class GridPosterior {
  private logWeights = [...prior]
  private observed = new Set<string>()
  private count = 0

  observe(itemId: string, logProbability: ((theta: number) => number) | null): void {
    if (this.observed.has(itemId)) throw new Error('DUPLICATE_TRIAL_ITEM')
    this.observed.add(itemId)
    if (logProbability === null) return

    this.count++
    for (let index = 0; index < thetaGrid.length; index++) {
      this.logWeights[index] += logProbability(thetaGrid[index])
    }
    // Recentering keeps accumulated log weights finite across long forms.
    const max = Math.max(...this.logWeights)
    if (!Number.isFinite(max)) throw new Error('UNDEFINED_POSTERIOR')
    this.logWeights = this.logWeights.map(weight => weight - max)
  }

  weights(): Float64Array {
    return weightsFromLog(this.logWeights)
  }

  estimate(): EapEstimate {
    if (!this.count) return { theta: null, se: null, answered: 0, outsideRange: false }
    const weights = this.weights()
    let theta = 0
    for (let index = 0; index < weights.length; index++) theta += weights[index] * thetaGrid[index]
    let variance = 0
    for (let index = 0; index < weights.length; index++) variance += weights[index] * (thetaGrid[index] - theta) ** 2
    const last = this.logWeights.length - 1
    // A rising posterior at a grid boundary means its mode is at or beyond
    // the calibrated reporting grid. Keep the estimate for offline diagnostics.
    const outsideRange = this.logWeights[0] >= this.logWeights[1] ||
      this.logWeights[last] >= this.logWeights[last - 1]
    return { theta, se: Math.sqrt(variance), answered: this.count, outsideRange }
  }
}

export class TwoPlPosterior {
  private posterior = new GridPosterior()

  observe(item: TwoPlItem, response: 0 | 1 | null): void {
    if (response !== 0 && response !== 1 && response !== null) throw new Error('INVALID_BINARY_TRIAL')
    this.posterior.observe(item.itemId, response === null ? null : theta => {
      const logit = item.a * (theta - item.b)
      return response === 1 ? -softplus(-logit) : -softplus(logit)
    })
  }

  weights(): Float64Array {
    return this.posterior.weights()
  }

  estimate(): EapEstimate {
    return this.posterior.estimate()
  }
}

export function estimate2plEap(items: readonly TwoPlItem[], trials: readonly BinaryTrial[]): EapEstimate {
  const byId = validate2plItems(items)
  const posterior = new TwoPlPosterior()
  for (const trial of trials) {
    const item = byId.get(trial.itemId)
    if (!item) throw new Error('UNKNOWN_CALIBRATED_ITEM')
    posterior.observe(item, trial.response)
  }
  return posterior.estimate()
}
