// The engine and browser use the same frozen item bank and scheduling algorithm.
export type Fraction = readonly [number, number]
export const structures = ['sameDenominator', 'sameNumerator', 'congruent', 'incongruent', 'equivalent'] as const
export type Structure = typeof structures[number]
export const responses = ['left', 'equal', 'right'] as const
export type Relation = typeof responses[number]
export interface FractionItem { itemId: string; structure: Structure; left: Fraction; right: Fraction }
type Pair = readonly [Fraction, Fraction]

const sameDenominator: Pair[] = [
  [[1, 5], [3, 5]], [[3, 8], [5, 8]], [[2, 7], [6, 7]],
  [[3, 10], [7, 10]], [[5, 9], [7, 9]], [[2, 11], [4, 11]],
]
const sameNumerator: Pair[] = [
  [[2, 3], [2, 5]], [[3, 4], [3, 8]], [[4, 7], [4, 9]],
  [[1, 5], [1, 7]], [[5, 7], [5, 9]], [[3, 7], [3, 10]],
]
// Each incongruent pair uses the complements of its congruent partner.
// The two conditions share denominators and absolute fraction distance.
const differentComponents: Pair[] = [
  [[1, 3], [3, 6]], [[2, 5], [4, 8]], [[1, 4], [3, 8]],
  [[2, 3], [5, 7]], [[1, 5], [3, 10]], [[3, 7], [5, 10]],
]
const equivalent: Pair[] = [
  [[1, 3], [3, 9]], [[2, 3], [6, 9]], [[1, 4], [2, 8]],
  [[3, 4], [9, 12]], [[2, 5], [4, 10]], [[1, 2], [5, 10]],
]
const complement = ([num, den]: Fraction): Fraction => [den - num, den]
const formalPairs: Record<Structure, Pair[]> = {
  sameDenominator, sameNumerator, congruent: differentComponents,
  incongruent: differentComponents.map(([a, b]) => [complement(a), complement(b)]),
  equivalent,
}

export function fractionRelation(left: Fraction, right: Fraction): Relation {
  const difference = left[0] * right[1] - right[0] * left[1]
  if (difference === 0) return 'equal'
  return difference > 0 ? 'left' : 'right'
}

function random(seed: string) {
  let state = 2166136261
  for (const character of seed) state = Math.imul(state ^ character.charCodeAt(0), 16777619) >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function shuffled<T>(values: readonly T[], next: () => number) {
  const copy = [...values]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const other = copy[j]
    copy[j] = copy[i]
    copy[i] = other
  }
  return copy
}

export function fractionRelationsPlan(seed: string, total: number): FractionItem[] {
  if (!seed || ![10, 20, 30].includes(total)) throw new Error('Fraction relations requires a seed and 10, 20 or 30 trials')
  const next = random(seed + '/fractionrelations-v1/formal')
  const indices = [0, 1, 2, 3, 4, 5]
  const paired = shuffled(indices, next)
  const order: Record<Structure, number[]> = {
    sameDenominator: shuffled(indices, next), sameNumerator: shuffled(indices, next),
    congruent: paired, incongruent: paired, equivalent: shuffled(indices, next),
  }
  const result: FractionItem[] = []
  for (let block = 0; block < total / 10; block++) {
    const items: FractionItem[] = []
    for (const structure of structures) {
      const wantLeftFirst = next() < 0.5
      const selected = order[structure].slice(2 * block, 2 * block + 2)
      selected.forEach((index, position) => {
        const [a, b] = formalPairs[structure][index]
        const wantLeft = position === 0 ? wantLeftFirst : !wantLeftFirst
        const swap = structure === 'equivalent' ? wantLeft : (fractionRelation(a, b) === 'left') !== wantLeft
        items.push({ itemId: structure + '-' + (index + 1), structure, left: swap ? b : a, right: swap ? a : b })
      })
    }
    result.push(...shuffled(items, next))
  }
  return result
}

// Complete rehearsal every round. Items are disjoint from the formal item bank.
const practice: Record<Structure, Pair[]> = {
  sameDenominator: [[[1, 4], [3, 4]], [[5, 8], [1, 8]], [[2, 9], [4, 9]]],
  sameNumerator: [[[1, 3], [1, 6]], [[3, 10], [3, 5]], [[2, 7], [2, 9]]],
  congruent: [[[1, 4], [2, 6]], [[4, 6], [1, 3]], [[2, 7], [5, 8]]],
  incongruent: [[[3, 4], [4, 8]], [[4, 9], [3, 5]], [[3, 5], [4, 10]]],
  equivalent: [[[1, 2], [3, 6]], [[4, 6], [2, 3]], [[3, 9], [2, 6]]],
}
export function fractionRelationsPractice(round: number): FractionItem[] {
  if (!Number.isInteger(round) || round < 0 || round > 2) throw new Error('Unsupported fraction practice round')
  return structures.map(structure => {
    const [left, right] = practice[structure][round]
    return { itemId: 'practice-' + round + '-' + structure, structure, left, right }
  })
}
