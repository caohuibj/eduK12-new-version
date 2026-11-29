// ANT 2.0.0. The client and server carry identical copies of this deterministic
// schedule. The cross-runtime golden fixture binds both implementations.
export const cueTypes = ['none', 'central', 'double', 'spatial_valid'] as const
export const flankerTypes = ['congruent', 'incongruent', 'neutral'] as const
export type Cue = typeof cueTypes[number]
export type Flanker = typeof flankerTypes[number]
export type Direction = 'left' | 'right'
export type Location = 'top' | 'bottom'
export interface Stimulus {
  cue: Cue
  flanker: Flanker
  location: Location
  direction: Direction
  preCueMs: number
}

export const formalTiming = { cueMs: 100, postCueMs: 400, windowMs: 1700, trialMs: 4000 } as const
export const practiceTiming = { ...formalTiming, windowMs: 3500, trialMs: 6000 } as const
export const practiceCount = 8
export const practiceMinimum = 7
export const maximumPracticeRounds = 3
export const blockLength = (total: number) => total === 48 ? 48 : 96

function randomStream(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let n = Math.imul(state ^ (state >>> 15), state | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle<T>(items: readonly T[], seed: string) {
  const values = [...items]
  const random = randomStream(seed)
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[values[i], values[j]] = [values[j], values[i]]
  }
  return values
}

const jitter = (stream: string) => 400 + Math.floor(randomStream(stream)() * 1200)
const directions = ['left', 'right'] as const
const locations = ['top', 'bottom'] as const
const cells = cueTypes.flatMap(cue => locations.flatMap(location =>
  directions.flatMap(direction => flankerTypes.map(flanker => ({ cue, location, direction, flanker })))))

export function formalPlan(seed: string, total: number): Stimulus[] {
  if (!seed || ![48, 96, 288].includes(total)) throw new Error('ANT requires a seed and 48, 96 or 288 formal trials')
  const length = blockLength(total)
  const block = length === 48 ? cells : [...cells, ...cells]
  return Array.from({ length: total / length }, (_, n) => shuffle(block, seed + '/test/order/' + n))
    .flat().map((cell, i) => ({ ...cell, preCueMs: jitter(seed + '/test/jitter/' + i) }))
}

export function practicePlan(seed: string, round: number): Stimulus[] {
  const stream = seed + '/guided-practice/' + round
  return shuffle(cueTypes, stream + '/cues').flatMap((cue, i) =>
    shuffle(directions, stream + '/directions/' + i).map((direction, j) => ({
      cue, direction, location: (i + j) % 2 ? 'top' : 'bottom',
      flanker: i === 0 ? 'neutral' : i === 1 ? 'congruent' : 'incongruent',
      preCueMs: jitter(stream + '/jitter/' + (i * 2 + j)),
    })))
}
