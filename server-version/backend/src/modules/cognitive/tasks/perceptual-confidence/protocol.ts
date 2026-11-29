/** Frozen visual schedule. Keep the backend/frontend copies byte-identical (separate builds).
 * Source: 273c1290, perceptual-confidence/protocol.ts. Sixty-item blocks retain its exact order.
 */
export type Side = 'left' | 'right'
export const ratings = [1, 2, 3, 4] as const
export type Rating = typeof ratings[number]
export type Input = 'keyboard' | 'pointer' | 'touch' | 'assistive'
export const scheduleVersion = 'pc-fnv1a-xorshift32-block60-v1'
const strengths = [4, 10, 20] as const
export interface Item { target: Side; strength: number; stimulusId: string }

export function random(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0
  state ||= 0x9e3779b9
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

export function formalItems(seed: string, total: number): Item[] {
  if (!seed || ![12, 60, 300].includes(total)) throw Error('Invalid perceptual-confidence schedule')
  const items: Item[] = []
  const perBlock = Math.min(60, total)
  for (let block = 0; block < total / perBlock; block++) {
    const cells: Item[] = []
    for (const target of ['left', 'right'] as const) {
      for (const strength of strengths) {
        for (let rep = 0; rep < perBlock / 6; rep++) {
          cells.push({ target, strength, stimulusId: `${seed}:formal:${block}:${target}:${strength}:${rep}` })
        }
      }
    }
    const rng = random(`${scheduleVersion}:${seed}:${block}`)
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[cells[i], cells[j]] = [cells[j], cells[i]]
    }
    items.push(...cells)
  }
  return items
}
