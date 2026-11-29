import {
  screen,
  exposure,
  labels,
  shuffled,
  likelihood,
  normalize,
  type Program,
} from '../shared/block-activities/protocol'
import { wordPairs } from '../shared/block-activities/word-pairs'
export const material = 'delayedjudgment-cued-v1'
export interface Recall {
  level: number
  right: boolean
  blank: boolean
}
export function* activity(seed: string, block: number, training: boolean): Program<Recall[]> {
  const pairs = wordPairs(seed, block, 6, training).slice(0, training ? 2 : 6)
  if (training)
    yield {
      ...screen('rule', '预测的是哪件事？', labels(['稍后只看线索能否想起搭档', '现在是否认识这个词'])),
      expected: '0',
      explain: '请预测稍后能否自己回忆出配对词。',
    }
  for (const [i, p] of pairs.entries())
    yield exposure('study' + i, '记住这对词', p.cue + ' — ' + p.target, training ? 1100 : 2200)
  yield exposure('delay', '稍等片刻', '从十开始默数倒数，直到出现线索。', training ? 1200 : 12000)
  const ratings = new Map<string, number>()
  for (const [i, p] of shuffled(pairs, seed, 'predict' + block).entries()) {
    const rating = yield screen('predict' + i, '稍后能想起它的配对词吗？', likelihood, p.cue)
    ratings.set(p.cue, Number(rating))
  }
  yield exposure('gap', '准备回忆', '下一阶段看到线索时，请输入它的配对词。', training ? 600 : 3000)
  const results: Recall[] = []
  for (const [i, p] of shuffled(pairs, seed, 'test' + block).entries()) {
    const typed = yield { id: 'recall' + i, title: '它的配对词是什么？', text: p.cue, entry: true }
    results.push({ level: ratings.get(p.cue)!, right: normalize(typed) === p.target, blank: !typed })
  }
  return results
}
