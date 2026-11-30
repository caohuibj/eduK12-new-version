import { shuffled, screen, option, type Program } from '../shared/block-activities/protocol'
export const material = 'synthetic-face-views-r1'
type View = 'front' | 'left' | 'right'
export interface Match {
  same: boolean
  response: string
  side: 'left' | 'right'
}
const picture = (id: number, view: View) => 'f' + String(id).padStart(2, '0') + '-' + view
export function* activity(seed: string, block: number, training: boolean): Program<Match[]> {
  const pool = training
    ? [0, 1, 2, 3]
    : shuffled(
        Array.from({ length: 40 }, (_, i) => i + 4),
        seed,
        material + '/identities',
      ).slice(block * 12, block * 12 + 12)
  const codes = training ? [0, 3] : shuffled([0, 1, 2, 3, 4, 5, 6, 7], seed, material + '/order/' + block)
  let cursor = 0
  const rows: Match[] = []
  for (const [i, code] of codes.entries()) {
    const same = code % 2 === 0,
      side = Math.floor(code / 2) % 2 === 0 ? 'left' : 'right'
    const a = pool[cursor++],
      b = same ? a : pool[cursor++]
    const pictures = [picture(a, 'front'), picture(b, side)]
    if (Math.floor(code / 4) % 2 === 1) pictures.reverse()
    const prompt = {
      ...screen('pair' + i, '这两张脸是同一个人吗？', [
        option('same', '同一个人'),
        option('different', '不同的人'),
        option('skip', '跳过本题'),
      ]),
      picture: pictures.join('/'),
    }
    const response = yield training
      ? {
          ...prompt,
          expected: same ? 'same' : 'different',
          explain: same
            ? '两张图来自相同的虚拟人物，只更换了视角。'
            : '两张图来自不同的虚拟人物。可同时观察鼻、口和下颌的形状。',
        }
      : prompt
    rows.push({ same, response, side })
  }
  return rows
}
