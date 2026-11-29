import { option, screen, shuffled, type Program } from '../shared/block-activities/protocol'
import bank from './clips.json'
export const material = 'mandarin-synthetic-prosody-r1'
export const moods = ['calm', 'joy', 'sad', 'anger'] as const
export const names = { calm: '平静', joy: '愉快', sad: '难过', anger: '生气' }
export type Mood = (typeof moods)[number]
export interface Judgment {
  target: Mood
  response: string
  heard: boolean
}
export function* activity(seed: string, block: number, training: boolean): Program<Judgment[]> {
  const order = shuffled(training ? [0, 1, 2, 3] : [0, 1, 2, 3, 4, 5, 6, 7], seed, material + '/order/' + block)
  const sentences = shuffled([2, 3, 4, 5, 6, 7], seed, material + '/sentences'),
    rows: Judgment[] = []
  for (const [i, code] of order.entries()) {
    const target = moods[code % 4],
      profile = training ? (code % 2 === 0 ? 'A' : 'B') : code < 4 ? 'A' : 'B'
    const sentence = training ? code % 2 : sentences[((code % 4) + (profile === 'A' ? 0 : 3) + block * 2) % 6]
    const clip = bank.find((x) => x.intended === target && x.profile === profile && x.sentence === sentence)!
    const listen = {
      ...screen('listen' + i, '听这句话的语气', [
        option('heard', '已完整播放'),
        option('unheard', '声音不清或未播完'),
      ]),
      clip: { id: clip.id, ms: clip.ms },
    }
    const heard =
      (yield training ? { ...listen, expected: 'heard', explain: '先听语气，下一页再选择。' } : listen) ===
      'heard'
    let response = ''
    if (heard) {
      const prompt = screen('judge' + i, '这句话听起来是什么语气？', [
        ...moods.map((k) => option(k, names[k])),
        option('skip', '跳过本题'),
      ])
      response = yield prompt
      if (training)
        yield screen(
          'explain' + i,
          '这段示范音的设计语气是「' + names[target] + '」',
          [option('next', '看下一段')],
          '请关注语调和节奏。',
        )
    }
    rows.push({ target, response, heard })
  }
  return rows
}
