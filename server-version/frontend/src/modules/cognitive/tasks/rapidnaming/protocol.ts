import { shuffled } from '../shared/block-activities/protocol'
export const material = 'rapidnaming-familiar-icons-v1'
export const icons = [
  ['fish', '鱼／小鱼'],
  ['umbrella', '伞／雨伞'],
  ['clock', '钟／时钟'],
  ['chair', '椅子'],
  ['comb', '梳子'],
] as const
export const itemOrder = (seed: string) => shuffled([1, 2, 3], seed, material + '/sheets')
export function grid(seed: string, item: number) {
  const values: string[] = []
  for (let row = 0; row < (item === 0 ? 2 : 6); row++) {
    const cells = shuffled(
      icons.map((x) => x[0]),
      seed,
      material + '/' + item + '/' + row,
    )
    if (values[values.length - 1] === cells[0]) [cells[0], cells[1]] = [cells[1], cells[0]]
    values.push(...cells)
  }
  return values
}
