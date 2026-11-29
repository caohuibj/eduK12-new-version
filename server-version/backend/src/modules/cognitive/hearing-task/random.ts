export function stream(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}
export function shuffle<T>(items: readonly T[], next: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1)),
      prior = a[i]
    a[i] = a[j]
    a[j] = prior
  }
  return a
}

// Three attempts draw different balanced answer positions, so memorizing a feedback sequence cannot pass a retry.
export function practicePositions(seed: string, round: number): readonly number[] {
  const patterns = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ]
  return shuffle(patterns, stream(seed))[round]
}
