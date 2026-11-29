import { stream, shuffle, practicePositions } from '../shared/tone-pair-random'

export type Retention = 'immediate' | 'shortDelay' | 'longDelay'
export interface DelayItem {
  itemId: string
  condition: Retention
  firstHz: number
  secondHz: number
  toneMs: number
  gapMs: number
}
export const intervals = { immediate: 250, shortDelay: 1500, longDelay: 4000 } as const
function quartet(next: () => number, condition: Retention, id: string): DelayItem[] {
  const low = 420 + Math.floor(next() * 181)
  const high = Math.round(low * 2 ** (3 / 12) * 100) / 100
  // Both the sample and the probe have identical frequency distributions on same and different trials.
  return [
    [low, low],
    [high, high],
    [low, high],
    [high, low],
  ].map(([firstHz, secondHz]) => ({
    firstHz,
    secondHz,
    condition,
    toneMs: 300,
    gapMs: intervals[condition],
    itemId: [id, condition, firstHz, secondHz].join('/'),
  }))
}
export function delayPlan(seed: string, total: number): DelayItem[] {
  if (!seed || ![24, 48, 72].includes(total)) throw new Error('Tone delay match needs a seed and 24, 48 or 72 trials')
  const next = stream(seed + '/tone-delay-v1/test')
  const baseline: DelayItem[] = [],
    delayed: DelayItem[] = []
  for (let block = 0; block < total / 12; block++) {
    baseline.push(...quartet(next, 'immediate', 'T' + block))
    delayed.push(...quartet(next, 'shortDelay', 'T' + block), ...quartet(next, 'longDelay', 'T' + block))
  }
  return [...shuffle(baseline, next), ...shuffle(delayed, next)]
}
export function delayPractice(seed: string, round: number): DelayItem[] {
  const next = stream(seed + '/tone-delay-v1/practice/' + round)
  const near = quartet(next, 'immediate', 'P' + round),
    far = quartet(next, 'longDelay', 'P' + round)
  const same = shuffle([near[0], far[1]], next)
  const different = shuffle([near[2], far[3]], next)
  const samePositions = practicePositions(seed + '/tone-delay-v1/practice-positions', round)
  return [0, 1, 2, 3].map((i) => (samePositions.includes(i) ? same : different).pop()!)
}
