export type MappingDirection = 'numberToDots' | 'dotsToNumber'
export interface QuantityItem {
  itemId: string; direction: MappingDirection; target: number; options: number[]; masks: number[]
  ink: 'fixedDot' | 'equalArea'
}

function random(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0
  return () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 4294967296 }
}
function shuffled<T>(items: readonly T[], next: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const v = a[i]
    a[i] = a[j]
    a[j] = v
  }
  return a
}
const targets = [2, 3, 4, 5, 6, 7, 8, 9]
const cells = Array.from({ length: 16 }, (_, i) => i)
function item(next: () => number, phase: string, direction: MappingDirection, target: number, position: number, ink: QuantityItem['ink']): QuantityItem {
  const near = target === 2 ? [3, 4] : target === 9 ? [7, 8] : [target - 1, target + 1]
  const options = shuffled(near, next)
  options.splice(position, 0, target)
  const shown = direction === 'numberToDots' ? options : [target]
  const masks = shown.map(n => shuffled(cells, next).slice(0, n).reduce((bits, at) => bits | (1 << at), 0))
  const itemId = [phase, direction, target, options.join(''), ink, masks.map(m => m.toString(16)).join('-')].join(':')
  return { itemId, direction, target, options, masks, ink }
}

export function symbolQuantityPlan(seed: string, total: number): QuantityItem[] {
  if (!seed || ![16, 32, 48].includes(total)) throw new Error('Symbol quantity needs a seed and 16, 32 or 48 trials')
  const next = random(seed + '/symbolquantity-v1/formal')
  const result: QuantityItem[] = []
  for (let block = 0; block < total / 16; block++) {
    const balanced = (['numberToDots', 'dotsToNumber'] as const).flatMap((direction, index) =>
      shuffled(targets, next).map((target, order) => item(next, 'test', direction, target,
        (order + block + index) % 3, order % 2 ? 'equalArea' : 'fixedDot')))
    result.push(...shuffled(balanced, next))
  }
  return result
}
export function symbolQuantityPractice(seed: string, round: number): QuantityItem[] {
  const next = random(seed + '/symbolquantity-v1/practice/' + round)
  return shuffled(targets, next).slice(0, 4).map((n, i) => item(next, 'practice', i % 2 ? 'dotsToNumber' : 'numberToDots',
    n, Math.floor(next() * 3), i < 2 ? 'fixedDot' : 'equalArea'))
}
