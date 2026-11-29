import { stream, shuffle, practicePositions } from '../shared/tone-pair-random'

export type Difficulty = 'fine' | 'middle' | 'wide'
export interface PitchItem {
  itemId: string
  firstHz: number
  secondHz: number
  toneMs: number
  gapMs: number
  level: Difficulty
}
export const levels = [
  ['fine', 2],
  ['middle', 5],
  ['wide', 12],
] as const
function pair(base: number, percent: number, highFirst: boolean, level: Difficulty, phase: string): PitchItem {
  const high = Math.round(base * (100 + percent)) / 100
  const firstHz = highFirst ? high : base,
    secondHz = highFirst ? base : high
  return { firstHz, secondHz, itemId: [phase, level, firstHz, secondHz].join('/'), level, toneMs: 350, gapMs: 350 }
}
export function pitchPlan(seed: string, total: number): PitchItem[] {
  if (!seed || ![12, 24, 36].includes(total))
    throw new Error('Pitch discrimination needs a seed and 12, 24 or 36 trials')
  const next = stream(seed + '/pitch-v1/test')
  const result: PitchItem[] = []
  for (let b = 0; b < total / 12; b++) {
    const block = levels.flatMap(([level, percent]) =>
      [480, 640].flatMap((carrier) =>
        [false, true].map((highFirst) =>
          pair(carrier + Math.floor(next() * 41) - 20, percent, highFirst, level, 'T' + b),
        ),
      ),
    )
    result.push(...shuffle(block, next))
  }
  return result
}
export function pitchPractice(seed: string, round: number): PitchItem[] {
  const next = stream(seed + '/pitch-v1/practice/' + round)
  const firstHigher = practicePositions(seed + '/pitch-v1/practice-positions', round)
  return [0, 1, 2, 3].map((i) =>
    pair(440 + Math.floor(next() * 120), i < 2 ? 25 : 18, firstHigher.includes(i), 'wide', 'P' + round),
  )
}
