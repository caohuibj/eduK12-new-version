import { screen, option, labels, shuffled, type Program } from '../shared/block-activities/protocol'
export const material = 'effortdiscount-switch-v1'
export interface Offer {
  high: boolean
  reward: number
  hits: number
  attempts: number
  skips: number
}
function* work(
  seed: string,
  id: string,
  hard: boolean,
  training: boolean,
): Program<{ hits: number; skips: number; attempts: number }> {
  const digits = shuffled([1, 2, 3, 4, 6, 7, 8, 9], seed, id),
    attempts = training ? 2 : 4
  let hits = 0,
    skips = 0
  for (let j = 0; j < attempts; j++) {
    const digit = digits[j],
      magnitude = hard && j % 2 === 1,
      options = magnitude ? ['比五小', '比五大'] : ['奇数', '偶数']
    const right = magnitude ? Number(digit > 5) : Number(digit % 2 === 0)
    const v = yield {
      ...screen(
        id + 'work' + j,
        magnitude ? '判断大小' : '判断奇偶',
        [...labels(options), option('?', '跳过此题')],
        String(digit),
      ),
      ...(training
        ? { expected: String(right), explain: '数字 ' + digit + ' 应选「' + options[right] + '」。' }
        : {}),
    }
    if (v === String(right)) hits++
    if (v === '?') skips++
  }
  return { hits, skips, attempts }
}
export function* activity(seed: string, block: number, training: boolean): Program<Offer[]> {
  if (training) {
    yield screen('easy-instruction', '先体验固定规则', [option('go', '体验固定规则')], '两次都判断奇偶。')
    yield* work(seed, 'easy-demo', false, true)
    yield screen(
      'hard-instruction',
      '再体验交替规则',
      [option('go', '体验交替规则')],
      '先判断奇偶，再判断大小。',
    )
    yield* work(seed, 'hard-demo', true, true)
    yield {
      ...screen('rule', '选择后要做什么？', labels(['实际完成刚选的工作', '只选想要的积分'])),
      expected: '0',
      explain: '每轮都要完成所选的工作，答对至少四分之三才获得该轮积分。',
    }
  }
  const offers = training ? [4] : shuffled([2, 2, 4, 4, 6, 6], seed, 'offers' + block),
    out: Offer[] = []
  for (const [i, reward] of offers.entries()) {
    const options = shuffled(
      [option('fixed', '固定规则 · 2 分'), option('switch', '交替规则 · ' + reward + ' 分')],
      seed,
      'side' + block + '/' + i,
    )
    const v = yield screen(
      'offer' + i,
      '选择本轮工作',
      options,
      '两边均做四题。固定规则只判断奇偶；交替规则逐题在奇偶与大小之间转换。',
    )
    const w = yield* work(seed, 'offer' + block + '/' + i, v === 'switch', false)
    yield screen(
      'payment' + i,
      '本轮已完成',
      [option('go', '继续')],
      '答对 ' +
        w.hits +
        ' / ' +
        w.attempts +
        '，获得 ' +
        (w.hits >= 3 ? (v === 'switch' ? reward : 2) : 0) +
        ' 个任务积分。',
    )
    out.push({ high: v === 'switch', reward, ...w })
  }
  return out
}
