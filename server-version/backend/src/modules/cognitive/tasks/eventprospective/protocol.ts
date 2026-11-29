/** The two programs replay the same balanced blocks from the frozen session seed. */
export const badges = ['星星', '月牙', '小花', '太阳'] as const
export type Badge = (typeof badges)[number]
export const shapes = ['圆形', '方形'] as const
export type Shape = (typeof shapes)[number]
export const actions = [...shapes, '特别键'] as const
export type Action = (typeof actions)[number]
export const retentionMs = 8000
export const fillerNumbers = [2, 5, 4, 7] as const
export interface Card {
  id: string
  badge: Badge
  shape: Shape
  period: 'baseline' | 'intention'
}
export const baselineCount = (total: number) => (total - 1) / 3
function generator(seed: string) {
  let value = 2166136261
  for (let i = 0; i < seed.length; i++) value = Math.imul(value ^ seed.charCodeAt(i), 16777619)
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0
    return value / 4294967296
  }
}
function shuffle<T>(array: T[], next: () => number) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[array[i], array[j]] = [array[j], array[i]]
  }
  return array
}
export function plan(seed: string, total: number) {
  if (!seed || ![25, 49, 73].includes(total)) throw Error('前瞻记忆需要有效的冻结种子和题量')
  const next = generator('eventprospective/v1/' + seed)
  const target = badges[Math.floor(next() * badges.length)]
  const cards: Card[] = []
  for (let start = 0; start < total - 1; start += 8) {
    const block = shuffle(
      badges.flatMap((badge) => shapes.map((shape) => ({ badge, shape }))),
      next,
    )
    if (start === baselineCount(total)) {
      // Delay the first opportunity. All eight shape/badge combinations still appear exactly once.
      for (let i = 0; i < 2; i++)
        if (block[i].badge === target) {
          const j = block.findIndex((card, pos) => pos > 1 && card.badge !== target)
          ;[block[i], block[j]] = [block[j], block[i]]
        }
    }
    for (const card of block)
      cards.push({
        ...card,
        id: start + '-' + badges.indexOf(card.badge) + '-' + shapes.indexOf(card.shape),
        period: start < baselineCount(total) ? 'baseline' : 'intention',
      })
  }
  return { target, cards }
}
