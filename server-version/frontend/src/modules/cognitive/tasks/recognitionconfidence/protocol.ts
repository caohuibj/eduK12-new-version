import {
  screen,
  exposure,
  option,
  labels,
  shuffled,
  likelihood,
  type Program,
} from '../shared/block-activities/protocol'
const words =
  '风铃 山泉 火炉 竹篮 白云 纸船 信封 棉衣 羽毛 窗户 木门 口袋 河岸 砂糖 铃铛 日历 沙漏 云梯 车轮 炉灶 蝴蝶 火柴 书页 田野 画框 台灯 沙发 钢琴 棋盘 石阶 溪水 图钉 茶杯 毛衣 浪花 木桶'.split(
    ' ',
  )
export const material = 'recognitionconfidence-words-v1'
export interface Choice {
  correct: boolean
  confidence: number | null
  old: boolean
  yes: boolean
}
export function* activity(seed: string, block: number, training: boolean): Program<Choice[]> {
  const bank = training
    ? shuffled(['石桥', '书架', '黄瓜', '水滴'], seed, 'practice')
    : shuffled(words, seed, material).slice(block * 12, block * 12 + 12)
  const old = bank.slice(0, bank.length / 2)
  if (training)
    yield {
      ...screen(
        'rule',
        '先判断，再报信心',
        labels(['看到这个词很熟悉', '在本组学习页见过它']),
        '什么情况下选「见过」？',
      ),
      expected: '1',
      explain: '只回想本组学习页。',
    }
  for (const [i, w] of old.entries()) yield exposure('study' + i, '记住这个词', w, training ? 900 : 1600)
  const answers: Choice[] = []
  for (const [i, w] of shuffled(bank, seed, 'probe' + block).entries()) {
    const seen = yield screen(
      'probe' + i,
      '本组学习时见过这个词吗？',
      [option('yes', '见过'), option('no', '没见过')],
      w,
    )
    const confidence = yield screen('confidence' + i, '刚才的判断，你有多大把握？', [
      ...likelihood,
      option('?', '跳过信心判断'),
    ])
    answers.push({
      correct: (seen === 'yes') === old.includes(w),
      old: old.includes(w),
      yes: seen === 'yes',
      confidence: confidence === '?' ? null : Number(confidence),
    })
  }
  return answers
}
