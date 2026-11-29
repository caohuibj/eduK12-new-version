import { screen, option, labels, shuffled, type Program } from '../shared/block-activities/protocol'
export const material = 'dynamicworld-reservoir-v1'
type State = [number, number]
export interface WorldResult {
  identified: number
  links: number
  distance: number
  success: boolean
  explored: number
  actions: number
}
const moves = [
  option('a+', '旋钮甲加一'),
  option('a-', '旋钮甲减一'),
  option('b+', '旋钮乙加一'),
  option('b-', '旋钮乙减一'),
  option('hold', '两个旋钮不动'),
]
export function makeWorld(seed: string, index: number, training: boolean) {
  const permutation = shuffled([0, 1, 2, 3, 4, 5, 6, 7], seed, material),
    code = training ? 0 : permutation[index]
  const first = code % 2,
    second = 1 - first,
    signA = code & 2 ? -1 : 1,
    signB = code & 4 ? -1 : 1
  function advance(state: State, move: string): State {
    const next: State = [...state]
    if (move[0] === 'a') next[first] += (move === 'a+' ? 1 : -1) * signA
    if (move[0] === 'b') next[second] += (move === 'b+' ? 1 : -1) * signB
    if (state[first] >= 4) next[second]++
    return next.map((n) => Math.max(0, Math.min(6, n))) as State
  }
  return { first, second, signA, signB, advance }
}
const display = (s: State) => '蓝池 ' + s[0] + ' 格，橙池 ' + s[1] + ' 格。'
export function* activity(seed: string, block: number, training: boolean): Program<WorldResult> {
  const world = makeWorld(seed, block, training)
  let state: State = [3, 3]
  const unique = new Set<string>()
  if (training)
    yield {
      ...screen(
        'rule',
        '探索时怎样看旋钮的作用？',
        labels(['试动一个旋钮，看两池下一刻的变化', '只看旋钮的名称']),
      ),
      expected: '0',
      explain: '一次只改一项，也可以让两个旋钮都不动，观察延迟变化。',
    }
  for (let i = 0; i < (training ? 3 : 6); i++) {
    const move = yield screen(
      'explore' + i,
      '探索两池的规律',
      moves,
      display(state) + '每次操作前进一刻，探索后会重置。',
    )
    unique.add(move)
    state = world.advance(state, move)
  }
  yield screen('endExplore', '探索结束', [option('go', '记录推断')], display(state))
  let identified = 0
  const directions = labels(['蓝池上升', '蓝池下降', '橙池上升', '橙池下降'])
  for (const [id, name, truth] of [
    ['a', '甲', world.first * 2 + Number(world.signA < 0)],
    ['b', '乙', world.second * 2 + Number(world.signB < 0)],
  ] as const) {
    const answer = yield screen(
      'direct' + id,
      '单独把旋钮' + name + '加一，直接作用是什么？',
      directions,
      '假设两池都从 3 格开始。',
    )
    identified += Number(Number(answer) === truth)
  }
  const answer = yield screen(
    'lag',
    '哪条规律最符合延迟变化？',
    labels(['蓝池达到4格后，下一刻橙池再多1格', '橙池达到4格后，下一刻蓝池再多1格', '两池没有延迟影响']),
  )
  identified += Number(Number(answer) === world.first)
  state = [3, 3]
  const goal: State = [0, 0]
  goal[world.first] = 4
  goal[world.second] = 5
  let actions = 0
  for (let i = 0; i < 4; i++) {
    const move = yield screen(
      'control' + i,
      '调节两池达到目标',
      [...moves, option('finish', '结束调节')],
      display(state) + '目标为' + display(goal) + '还可操作 ' + (4 - i) + ' 次。',
    )
    if (move === 'finish') break
    actions++
    state = world.advance(state, move)
  }
  const distance = Math.abs(state[0] - goal[0]) + Math.abs(state[1] - goal[1])
  yield screen('end', '本次调节结束', [option('go', '完成本组')], display(state) + '目标为' + display(goal))
  return { identified, links: 3, distance, success: distance === 0, explored: unique.size, actions }
}
