import { shuffled } from '../shared/block-activities/protocol'
export const material = 'sound-induced-flash-v1'
export const gapMs = 83
export function conditions(seed: string, block: number, practice = false) {
  const cells = [
    [1, 1],
    [1, 2],
    [2, 2],
    [2, 1],
    [1, 0],
    [2, 0],
    [0, 1],
    [0, 2],
  ].map(([flashes, beeps]) => ({ flashes, beeps }))
  if (practice) return [cells[0], cells[5], cells[6]]
  return [
    ...shuffled(cells, seed, material + '/' + block + '/0'),
    ...shuffled(cells, seed, material + '/' + block + '/1'),
  ]
}
