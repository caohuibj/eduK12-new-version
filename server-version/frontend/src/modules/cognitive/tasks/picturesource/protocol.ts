import { screen, exposure, option, labels, shuffled, type Program } from '../shared/block-activities/protocol'
export const material = 'picturesource-albums-v1'
const pictures =
  'lamp fan pot flask shirt shorts pack basket umbrella hat clock watch scissors pliers comb brush guitar violin train sail broom mop chair table'.split(
    ' ',
  )
export interface Recognition {
  old: boolean
  yes: boolean
  sourceCorrect: boolean
}
export function* activity(seed: string, block: number, training: boolean): Program<Recognition[]> {
  const list = training
    ? shuffled(['fish', 'pencil'], seed, 'practice')
    : shuffled(pictures, seed, material).slice(block * 8, (block + 1) * 8)
  const old = list.slice(0, list.length / 2),
    offset = shuffled([0, 1], seed, 'album' + block)[0]
  const album = (i: number) => ((i + offset) % 2 === 0 ? '山册' : '海册')
  if (training)
    yield {
      ...screen('rule', '认出本组学过的图以后做什么？', labels(['选择学习时的图册', '选择自己最喜欢的图册'])),
      expected: '0',
      explain: '回想这一张最初来自哪本图册。',
    }
  for (const [i, pic] of old.entries())
    yield exposure('study' + i, '收录在' + album(i), '记住图片，也记住册名。', training ? 1100 : 2100, pic)
  const out: Recognition[] = []
  for (const [i, pic] of shuffled(list, seed, 'probe' + block).entries()) {
    const v = yield {
      ...screen('probe' + i, '本组见过这张图吗？', [option('yes', '见过'), option('no', '没见过')]),
      picture: pic,
    }
    let source = ''
    if (v === 'yes')
      source = yield {
        ...screen('source' + i, '它当时在哪本图册？', [
          option('mountain', '山册'),
          option('sea', '海册'),
          option('?', '记不清'),
        ]),
        picture: pic,
      }
    const idx = old.indexOf(pic)
    out.push({
      old: idx >= 0,
      yes: v === 'yes',
      sourceCorrect: idx >= 0 && v === 'yes' && source === (album(idx) === '山册' ? 'mountain' : 'sea'),
    })
  }
  return out
}
