import { seededRandom, shuffleInPlace } from '../../randomization-primitives'

export const kinds = ['AX', 'AY', 'BX', 'BY'] as const
export type Kind = (typeof kinds)[number]
export interface Item {
  cue: string
  probe: string
}
export const stimulusVersion = 'letters-context-v1'
export const windowMs = 1700
export const kind = (item: Item): Kind =>
  item.cue === 'A' ? (item.probe === 'X' ? 'AX' : 'AY') : item.probe === 'X' ? 'BX' : 'BY'
export const answer = (item: Item): 0 | 1 => (kind(item) === 'AX' ? 0 : 1)
export function plan(seed: string, total: number) {
  if (!seed || ![40, 80, 120].includes(total)) throw Error('AX任务设置有误')
  const draw = seededRandom(seed, 'axcpt-context-v1')
  const items: Item[] = []
  for (let start = 0; start < total; start += 20) {
    const alternatives = shuffleInPlace(['B', 'D', 'H', 'K'], draw)
    const otherProbes = shuffleInPlace(['M', 'P', 'R', 'T'], draw)
    const block: Item[] = Array.from({ length: 14 }, () => ({ cue: 'A', probe: 'X' }))
    for (let i = 0; i < 2; i++)
      block.push(
        { cue: 'A', probe: otherProbes[i] },
        { cue: alternatives[i], probe: 'X' },
        { cue: alternatives[i + 2], probe: otherProbes[i + 2] },
      )
    items.push(...shuffleInPlace(block, draw))
  }
  return items
}
export const timing = (_item: Item, practice: boolean) => ({
  fixMs: 400,
  cueMs: practice ? 700 : 450,
  gapMs: 850,
  windowMs: practice ? 2800 : windowMs,
})
export function practice(round: number): Item[] {
  const examples = [
    { cue: 'A', probe: 'X' },
    { cue: 'A', probe: 'M' },
    { cue: 'D', probe: 'X' },
    { cue: 'H', probe: 'R' },
  ]
  return examples.map((_, i) => examples[(i + round) % examples.length])
}
