// Version 1.0.0. Runtime copies are bound by cross-runtime golden masks.
export interface CountingSet { masks: number[] }
export const values = [2, 3, 4, 5, 6, 7] as const
export const slots = 12
export const maximumPracticeRounds = 3

function random(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function shuffled<T>(items: readonly T[], next: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const value = copy[i]
    copy[i] = copy[j]
    copy[j] = value
  }
  return copy
}

function makeScreen(n: number, next: () => number) {
  return shuffled(Array.from({ length: slots }, (_, i) => i), next)
    .slice(0, n).reduce((mask, position) => mask | (1 << position), 0)
}

export function countTargets(mask: number) {
  let n = 0
  for (let i = 0; i < slots; i++) if (mask & (1 << i)) n++
  return n
}

export function countingSpanPlan(seed: string, total: number): CountingSet[] {
  if (!seed || ![3, 6, 9].includes(total)) throw new Error('Counting span requires a seed and 3, 6 or 9 sets')
  const next = random(seed + '/countingspan-v1/formal')
  const sets: CountingSet[] = []
  let counts: number[] = []
  for (let block = 0; block < total / 3; block++) {
    for (const length of shuffled([2, 3, 4], next)) {
      const masks = Array.from({ length }, () => {
        if (!counts.length) counts = shuffled(values, next)
        return makeScreen(counts.pop()!, next)
      })
      sets.push({ masks })
    }
  }
  return sets
}

export function countingSpanPractice(seed: string, round: number) {
  const next = random(seed + '/countingspan-v1/practice/' + round)
  // Separate single-screen counting from the complete two-screen memory rehearsal.
  const ns = shuffled(values, next)
  return { counting: ns.slice(0, 2).map(n => makeScreen(n, next)), integrated: ns.slice(2, 4).map(n => makeScreen(n, next)) }
}
