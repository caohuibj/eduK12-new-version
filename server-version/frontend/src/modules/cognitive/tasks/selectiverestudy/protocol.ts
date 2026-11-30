import {
  screen,
  exposure,
  option,
  labels,
  shuffled,
  normalize,
  type Program,
} from '../shared/block-activities/protocol'
import { wordPairs } from '../shared/block-activities/word-pairs'
export const material = 'selectiverestudy-slots-v1'
export interface Allocation {
  self: boolean
  initial: number
  final: number
  items: number
  picks: number
  weakPicks: number
  repeats: number
  slots: number
}
export function* activity(seed: string, block: number, training: boolean): Program<Allocation[]> {
  const pairs = wordPairs(seed, block, 8, training)
  const half = pairs.length / 2,
    results: Allocation[] = []
  if (training)
    yield {
      ...screen('rule', '自选轮怎样使用重学时间？', labels(['自己选要再看的一对词', '所有词自动再看一遍'])),
      expected: '0',
      explain: '每次只能选一对。也可以再选同一对。',
    }
  const order = shuffled([true, false], seed, 'first-arm')
  if (block % 2) order.reverse()
  for (const [arm, self] of order.entries()) {
    const set = pairs.slice(arm * half, (arm + 1) * half),
      prefix = 'set' + arm + '-'
    yield screen(
      prefix + 'begin',
      self ? '这一轮自己选重学项目' : '这一轮按指定顺序重学',
      [option('go', '开始本轮')],
      '先学词对，第一次回忆后再重学，最后再回忆。',
    )
    for (const [i, p] of set.entries())
      yield exposure(prefix + 'study' + i, '记住这对词', p.cue + ' — ' + p.target, training ? 700 : 1800)
    const missed = new Set<number>()
    for (const [i, p] of set.entries()) {
      const v = yield { id: prefix + 'first' + i, title: '第一次回忆', text: p.cue, entry: true }
      if (normalize(v) !== p.target) missed.add(i)
    }
    const chosen: number[] = [],
      slots = training ? 1 : 3,
      fixed = shuffled(
        set.map((_, i) => i),
        seed,
        prefix + 'fixed' + block,
      )
    for (let i = 0; i < slots; i++) {
      const slot = prefix + 'slot' + i
      let item: number | null = null
      if (self) {
        const pick = yield {
          ...screen(
            slot,
            '选一对重学',
            set.map((p, j) => option(String(j), p.cue)),
            '在本时段选一项，倒计时结束后显示。',
          ),
          duration: training ? 1800 : 3000,
        }
        if (pick !== '') item = Number(pick)
      } else {
        item = fixed[i]
        yield exposure(slot, '本时段指定项目', set[item].cue, training ? 1800 : 3000)
      }
      if (item !== null) chosen.push(item)
      yield exposure(
        prefix + 'review' + i,
        item === null ? '本时段未选' : '再次学习',
        item === null ? '等待下一个时段' : set[item].cue + ' — ' + set[item].target,
        training ? 700 : 1800,
      )
    }
    let final = 0
    for (const [i, p] of shuffled(set, seed, prefix + 'last' + block).entries()) {
      const v = yield { id: prefix + 'last' + i, title: '最后一次回忆', text: p.cue, entry: true }
      if (normalize(v) === p.target) final++
    }
    results.push({
      self,
      initial: set.length - missed.size,
      final,
      items: set.length,
      picks: chosen.length,
      weakPicks: chosen.filter((i) => missed.has(i)).length,
      repeats: chosen.length - new Set(chosen).size,
      slots,
    })
  }
  return results
}
