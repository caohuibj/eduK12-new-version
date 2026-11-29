export type Slot = 'left' | 'right' | 'top' | 'bottom'
export const anchors = {
  water: { glyph: '氵', slot: 'left', example: '河' },
  heart: { glyph: '忄', slot: 'left', example: '快' },
  blade: { glyph: '刂', slot: 'right', example: '刚' },
  seal: { glyph: '卩', slot: 'right', example: '印' },
  roof: { glyph: '宀', slot: 'top', example: '安' },
  grass: { glyph: '艹', slot: 'top', example: '花' },
  fire: { glyph: '灬', slot: 'bottom', example: '热' },
  dish: { glyph: '皿', slot: 'bottom', example: '盆' },
} as const
export type Anchor = keyof typeof anchors
export type Item = { id: string; anchor: Anchor; slot: Slot; partner: number }
const opposite: Record<Slot, Slot> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }
const groups: readonly (readonly Anchor[])[] = [
  ['water', 'heart'],
  ['blade', 'seal'],
  ['roof', 'grass'],
  ['fire', 'dish'],
]
export const structure = (i: Item) => (i.slot === 'left' || i.slot === 'right' ? 'horizontal' : 'vertical')
export const answerFor = (i: Item) => Number(i.slot !== anchors[i.anchor].slot)
export const practiceItems: Item[] = [
  { id: 'p1', anchor: 'water', slot: 'left', partner: 24 },
  { id: 'p2', anchor: 'roof', slot: 'bottom', partner: 25 },
  { id: 'p3', anchor: 'blade', slot: 'left', partner: 26 },
  { id: 'p4', anchor: 'dish', slot: 'bottom', partner: 27 },
]
export function practiceRound(round: number): Item[] {
  if (round === 0) return practiceItems
  return practiceItems.map((item, i) => ({
    ...item,
    id: item.id + '-' + round,
    slot: round % 2 ? opposite[item.slot] : item.slot,
    partner: 24 + ((i + round) % 4),
  }))
}
function random(seed: string) {
  let state = 2166136261
  for (const ch of seed) state = Math.imul(state ^ ch.charCodeAt(0), 16777619) >>> 0
  state ||= 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}
function shuffled<T>(values: readonly T[], seed: string): T[] {
  const next = random(seed),
    out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function formalItems(seed: string, total: number): Item[] {
  if (!seed || ![8, 16, 24].includes(total)) throw Error('Invalid orthographic position schedule')
  const partners = shuffled(
    Array.from({ length: 24 }, (_, i) => i),
    seed + ':partners',
  )
  const result: Item[] = []
  for (let block = 0; block < total / 8; block++) {
    const cells = groups.flatMap((g, group) =>
      shuffled(g, seed + ':group:' + group + ':' + block).map((anchor, index) => {
        const usual = anchors[anchor].slot,
          slot = index === 0 ? usual : opposite[usual]
        const partner = partners[block * 8 + group * 2 + index]
        return { id: [anchor, slot, partner].join('-'), anchor, slot, partner }
      }),
    )
    result.push(...shuffled(cells, seed + ':block:' + block))
  }
  return result
}
