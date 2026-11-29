import { seededRandom, shuffleInPlace } from '../../randomization-primitives'

export interface Item {
  warning: boolean
  direction: 'left' | 'right'
  fixMs: number
  gapMs: number
}
export const stimulusVersion = 'central-warning-arrows-v1'
export const windowMs = 1500
export function plan(seed: string, total: number) {
  if (!seed || ![24, 48, 96].includes(total)) throw Error('预警任务设置有误')
  const draw = seededRandom(seed, 'alertingcue-balanced-v1')
  const items: Item[] = []
  for (let start = 0; start < total; start += 24) {
    const block: Item[] = []
    for (const warning of [true, false])
      for (const direction of ['left', 'right'] as const)
        for (const fixMs of [350, 600, 850])
          for (const gapMs of [300, 550]) block.push({ warning, direction, fixMs, gapMs })
    items.push(...shuffleInPlace(block, draw))
  }
  return items
}
export function timing(item: Item, practice: boolean) {
  return { fixMs: item.fixMs, cueMs: 100, gapMs: item.gapMs, windowMs: practice ? 2600 : windowMs }
}
export function practice(round: number): Item[] {
  return [0, 1, 2, 3].map((i) => ({
    warning: (i + round) % 3 !== 0,
    direction: (i + round) % 2 === 0 ? 'left' : 'right',
    fixMs: 500,
    gapMs: 500,
  }))
}
export const answer = (item: Item): 0 | 1 => (item.direction === 'left' ? 0 : 1)
