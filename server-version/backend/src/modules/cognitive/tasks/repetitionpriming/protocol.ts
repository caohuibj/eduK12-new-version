// Frozen twins in both packages ensure the server can reconstruct the browser's schedule.
export const exposureMs = 1500
export const maxFrameGapMs = 180
export const maxExposureMs = exposureMs + maxFrameGapMs
export interface Material {
  key: string
  name: string
  foils: string[]
}
const material = (key: string, name: string, ...foils: string[]): Material => ({ key, name, foils })
export const pairs = [
  [material('lamp', '台灯', '话筒', '蜡烛', '灯笼'), material('fan', '风扇', '车轮', '电钻', '喇叭')],
  [material('pot', '茶壶', '饭碗', '花盆', '漏斗'), material('flask', '水瓶', '油桶', '杯子', '罐头')],
  [material('shirt', '上衣', '背心', '围巾', '手套'), material('shorts', '短裤', '裙子', '袜子', '腰带')],
  [material('pack', '书包', '旅行箱', '枕头', '钱包'), material('basket', '提篮', '水桶', '抽屉', '饭盒')],
  [material('umbrella', '雨伞', '拐杖', '帐篷', '旗子'), material('hat', '草帽', '头盔', '盘子', '贝壳')],
  [material('clock', '闹钟', '挂钟', '门铃', '罗盘'), material('watch', '手表', '手链', '指南针', '皮带')],
  [
    material('scissors', '剪刀', '夹子', '筷子', '镊子'),
    material('pliers', '钳子', '锤子', '螺丝刀', '扳手'),
  ],
  [material('comb', '梳子', '锯子', '竹签', '尺子'), material('brush', '牙刷', '钢笔', '汤匙', '棉签')],
  [material('guitar', '吉他', '琵琶', '鼓', '号角'), material('violin', '小提琴', '二胡', '长笛', '口琴')],
  [material('train', '火车', '卡车', '轿车', '飞机'), material('sail', '帆船', '木筏', '汽艇', '潜艇')],
  [material('broom', '扫帚', '球拍', '铲子', '网兜'), material('mop', '拖把', '钓竿', '雪杖', '拖鞋')],
  [material('chair', '椅子', '梯子', '书架', '沙发'), material('table', '桌子', '木床', '柜子', '屏风')],
]
export const practiceStudy = material('fish', '鱼', '山羊', '兔子', '小鹿')
export const practiceTest = material('pencil', '铅笔', '蜡笔', '毛笔', '钢尺')
export const practiceOptions = ['毛笔', '钢尺', '铅笔', '蜡笔']
function hash(s: string) {
  let x = 2166136261
  for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0
  return x
}
function shuffle<T>(items: readonly T[], seed: string) {
  let x = hash(seed) || 1
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    const j = Math.floor(((x >>> 0) / 4294967296) * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
export const listFor = (seed: string) => hash(seed + '/list') % 2
export interface Item {
  stage: 'study' | 'test'
  item: Material
  pair: number
  seen: boolean
  options: string[]
}
export function schedule(seed: string, total: number): Item[] {
  const n = total / 3
  if (![4, 8, 12].includes(n)) throw new Error('Unknown frozen profile')
  const list = listFor(seed)
  const targets = pairs
    .slice(0, n)
    .flatMap((pair, i) => pair.map((item, side) => ({ pair: i, item, seen: side === (list + i) % 2 })))
  const study = shuffle(
    targets.filter((t) => t.seen),
    seed + '/exposure',
  ).map((t) => ({ ...t, stage: 'study' as const, options: [] }))
  const test = targets.map((t) => {
    const options = shuffle(t.item.foils, seed + '/' + t.item.key)
    const slots = shuffle([0, 1, 2, 3], seed + '/slots/' + t.seen + '/' + Math.floor(t.pair / 4))
    options.splice(slots[t.pair % 4], 0, t.item.name)
    return { ...t, stage: 'test' as const, options }
  })
  return [...study, ...shuffle(test, seed + '/recognition')]
}
