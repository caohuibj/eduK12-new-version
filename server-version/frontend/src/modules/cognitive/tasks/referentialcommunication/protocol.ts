import { shuffled, screen, option, type Program } from '../shared/block-activities/protocol'
export const material = 'shelf-perspective-original-v1'
const objects = ['手表', '雨伞', '时钟', '扫帚', '台灯', '椅子']
export interface Response {
  condition: 'speaker' | 'rule'
  conflict: boolean
  correct: boolean
  intrusion: boolean
}
export function* activity(seed: string, block: number, training: boolean): Program<Response[]> {
  const trials = training ? [0, 3] : shuffled([0, 1, 2, 3, 4, 5, 6, 7], seed, 'order/' + block)
  const collected: Response[] = []
  for (const [index, code] of trials.entries()) {
    const condition = code % 2 === 0 ? 'speaker' : 'rule',
      conflict = training || Math.floor(code / 2) % 2 === 0
    const larger = training ? index === 0 : (Math.floor(code / 4) + block) % 2 === 0
    const lane = material + '/' + (training ? 'p' : 'f') + '/' + block + '/' + code
    const [name, other, third] = shuffled(objects, seed, lane + '/names')
    const levels = shuffled([1, 2, 3, 4, 5], seed, lane + '/sizes')
      .slice(0, 3)
      .sort((a, b) => a - b)
    if (!larger) levels.reverse()
    const [opposite, middle, extreme] = levels.map(String)
    const targetSize = conflict ? middle : extreme,
      privateSize = conflict ? extreme : middle
    // Swap the extremal and intermediate sizes across the backing, keeping three same-category items in both conditions.
    const cards = shuffled(
      [
        { shown: true, size: targetSize, name, id: 'target' },
        { shown: true, size: opposite, name, id: 'opposite' },
        { shown: false, size: privateSize, name, id: 'private' },
        { shown: false, size: opposite, name: third, id: 'hidden' },
        { shown: true, size: privateSize, name: other, id: 'filler1' },
        { shown: true, size: targetSize, name: third, id: 'filler2' },
      ],
      seed,
      lane + '/positions',
    )
    const text =
      condition === 'speaker'
        ? '同伴在架子对面。背板挡住的格子只有你看得到。请按同伴能看到的物品选。'
        : '这一轮没有同伴。规则规定只能在没有背板的格子里选。'
    const prompt = screen(
      'shelf' + index,
      condition === 'speaker'
        ? '同伴说：请选' + (larger ? '最大' : '最小') + '的' + name
        : '按规则选' + (larger ? '最大' : '最小') + '的' + name,
      cards.map((c, n) =>
        option(String(n), [String(n + 1), c.shown ? '通格' : '背板', c.size, c.name].join('｜')),
      ),
      text,
    )
    const target = String(cards.findIndex((c) => c.id === 'target'))
    const choice = yield training
      ? {
          ...prompt,
          expected: target,
          explain: '背板格里的物品不参加比较。在剩下的同类物品中选出符合指令的一个。',
        }
      : prompt
    const selected = cards[Number(choice)]
    collected.push({
      condition,
      conflict,
      correct: choice === target,
      intrusion: conflict && selected.id === 'private',
    })
  }
  return collected
}
