import { screen, option, labels, shuffled, type Program } from '../shared/block-activities/protocol'
export const material = 'revealedpreference-budgets-v1'
export type Bundle = [number, number]
export interface Purchase {
  prices: Bundle
  budget: number
  selected: Bundle
  condition: number
}
const budgets: [number, number, number][] = [
  [1, 2, 4],
  [2, 1, 4],
  [1, 1, 3],
  [3, 1, 6],
  [1, 3, 6],
  [2, 2, 4],
]
export const cost = (p: Bundle, x: Bundle) => p[0] * x[0] + p[1] * x[1]
export function* activity(seed: string, block: number, training: boolean): Program<Purchase[]> {
  if (training)
    yield {
      ...screen(
        'rule',
        '哪种组合买得起？',
        labels(['两颗星加一片叶', '一颗星加一片叶']),
        '一颗星 2 分，一片叶 1 分，你有 3 分。',
      ),
      expected: '1',
      explain: '一颗星加一片叶正好用 3 分。',
    }
  const sequence = training ? [0, 1] : shuffled([0, 1, 2, 3, 4, 5, 0, 1], seed, 'budget' + block)
  const result: Purchase[] = []
  for (const [i, condition] of sequence.entries()) {
    const [a, b, budget] = budgets[condition],
      prices: Bundle = [a, b],
      options = []
    for (let stars = 0; stars <= Math.floor(budget / a); stars++)
      for (let leaves = 0; leaves <= Math.floor((budget - a * stars) / b); leaves++)
        options.push(option(stars + ',' + leaves, '★ ' + stars + ' 颗 · 叶 ' + leaves + ' 片'))
    const chosen = yield screen(
      'budget' + i,
      '选你最想要的组合',
      options,
      '预算 ' + budget + ' 分。每颗星 ' + a + ' 分，每片叶 ' + b + ' 分。剩余积分本轮结束后清零。',
    )
    const [x, y] = chosen.split(',').map(Number)
    result.push({ prices, budget, selected: [x, y], condition })
  }
  return result
}
