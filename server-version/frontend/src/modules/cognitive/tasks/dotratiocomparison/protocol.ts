export const algorithm = 'dot-ratio-area-extent-balanced-v1'
export const bankVersion = 'dot-ratio-procedural-v1'
export const durationMs = 250,
  fixationMs = 500,
  responseWindowMs = 4000
export const trialCounts = { experience: 24, standard: 48, research: 72 } as const
export const dotConfig = {
  totalTrials: 48,
  bankVersion,
  presentationMs: durationMs,
  fixationMs,
  responseWindowMs,
  report: { reportVersion: '3.0.0' as const, referenceMode: 'none' as const },
}
export const ratios = ['half', 'twoThirds', 'threeQuarters'] as const
export const areaConditions = ['sameSize', 'sameArea', 'reverseArea', 'largerDots'] as const
export type Side = 'left' | 'right'
export type Ratio = (typeof ratios)[number]
export type Area = (typeof areaConditions)[number]
export type Dot = { x: number; y: number; r: number }
export type Stimulus = {
  id: string
  ratio: Ratio
  area: Area
  moreSide: Side
  moreSpread: boolean
  left: Dot[]
  right: Dot[]
}
function generator(seed: string) {
  let state = 2166136261
  for (const character of seed) state = Math.imul(state ^ character.charCodeAt(0), 16777619)
  state ||= 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}
function shuffled<T>(values: readonly T[], seed: string): T[] {
  const result = [...values],
    next = generator(seed)
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const old = result[i]
    result[i] = result[j]
    result[j] = old
  }
  return result
}
// Equal-size, equal-total-area and reversed-total-area arrays dissociate number from total ink.
// Corner centres constrain the occupied hull. Broader arrays span > sqrt(2) times the narrower ones.
function scatter(n: number, r: number, half: number, seed: string): Dot[] {
  const next = generator(seed),
    low = 64 - half,
    high = 64 + half
  const dots: Dot[] = [
    { x: low, y: low, r },
    { x: high, y: low, r },
    { x: high, y: high, r },
    { x: low, y: high, r },
  ]
  for (let attempt = 0; dots.length < n && attempt < 8000; attempt++) {
    const x = low + next() * (2 * half),
      y = low + next() * (2 * half)
    if (dots.every((p) => Math.hypot(x - p.x, y - p.y) >= 2 * r + 1.6)) dots.push({ x, y, r })
  }
  if (dots.length !== n) throw Error('Could not generate separated dots')
  return dots
}
function make(
  id: string,
  ratio: Ratio,
  area: Area,
  moreSide: Side,
  moreSpread: boolean,
  seed: string,
): Stimulus {
  const next = generator(seed + ':parameters')
  const pair =
    ratio === 'half'
      ? next() < 0.5
        ? [8, 16]
        : [9, 18]
      : ratio === 'twoThirds'
        ? next() < 0.5
          ? [8, 12]
          : [10, 15]
        : next() < 0.5
          ? [9, 12]
          : [12, 16]
  const [fewer, more] = pair,
    base = 3.2 + next() * 0.6
  const moreRadius =
    area === 'largerDots'
      ? base * 1.18
      : area === 'sameSize'
        ? base
        : area === 'sameArea'
          ? base * Math.sqrt(fewer / more)
          : (base * fewer) / more
  const moreDots = scatter(more, moreRadius, moreSpread ? 48 : 28, seed + ':more')
  const fewerDots = scatter(fewer, base, moreSpread ? 28 : 48, seed + ':fewer')
  return {
    id,
    ratio,
    area,
    moreSide,
    moreSpread,
    left: moreSide === 'left' ? moreDots : fewerDots,
    right: moreSide === 'right' ? moreDots : fewerDots,
  }
}
export function dotPlan(seed: string, total: number): Stimulus[] {
  if (!seed || ![24, 48, 72].includes(total)) throw Error('Invalid array schedule')
  const schedule: Stimulus[] = []
  for (let block = 0; block < total / 24; block++) {
    const cells = ratios.flatMap((ratio, i) =>
      areaConditions.flatMap((area, j) =>
        (['left', 'right'] as const).map((side, k) => {
          const id = 'b' + block + '-' + ratio + '-' + area + '-' + side
          const flip = generator(seed + ':extent-order:' + i + ':' + j)() < 0.5
          return make(id, ratio, area, side, Boolean((block + k + Number(flip)) % 2), seed + ':' + id)
        }),
      ),
    )
    schedule.push(...shuffled(cells, seed + ':block:' + block))
  }
  return schedule
}
export function practicePlan(seed: string, round: number): Stimulus[] {
  const patterns = ['LLRR', 'LRLR', 'LRRL', 'RLLR', 'RLRL', 'RRLL']
  const sequence = shuffled(patterns, seed + ':practice-sides')[round % patterns.length]
  return Array.from(sequence, (letter) => (letter === 'L' ? ('left' as const) : ('right' as const))).map(
    (side, i) =>
      make(
        'practice-' + i,
        i < 2 ? 'half' : 'twoThirds',
        areaConditions[i % 4],
        side,
        i % 2 === 0,
        seed + ':practice:' + round + ':' + i,
      ),
  )
}
