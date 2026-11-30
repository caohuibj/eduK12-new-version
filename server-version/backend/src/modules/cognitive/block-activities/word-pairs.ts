import { shuffled } from './protocol'
const cues =
  '雨伞 火车 河流 山坡 书包 石桥 铃铛 木屋 灯塔 雪山 花篮 风筝 白帆 车站 沙滩 信箱 湖泊 屋顶 茶壶 田野 山洞 森林 操场 走廊'.split(
    ' ',
  )
const targets =
  '纽扣 桃子 贝壳 蜡烛 钥匙 叶子 刷子 水杯 皮球 松果 毛巾 积木 鸽子 扇子 锤子 勺子 丝带 笛子 花生 帽子 铅笔 金鱼 星星 尺子'.split(
    ' ',
  )
export function wordPairs(seed: string, block: number, size: number, training: boolean) {
  if (training)
    return [
      { cue: '小船', target: '月亮' },
      { cue: '大门', target: '苹果' },
      { cue: '房间', target: '饼干' },
      { cue: '书店', target: '石头' },
    ]
  const a = shuffled(cues, seed, 'cue'),
    b = shuffled(targets, seed, 'associate')
  return a.slice(block * size, (block + 1) * size).map((cue, i) => ({ cue, target: b[block * size + i] }))
}
