export type Condition = 'fragment' | 'whole'
export type NamingMode = 'self' | 'verbatim'
export type Status = 'completed' | 'interrupted' | 'skipped'
export type Item = { id: string; condition: Condition }
export type Response = {
  itemId: string
  condition: Condition
  entryMode: NamingMode
  attempts: (string | null)[]
  status: Status
}

// Numbered codes keep names out of student-visible stimulus attributes.
const objectNames: Record<string, string[]> = {
  x01: ['雨伞', '伞', '阳伞', '遮阳伞', '傘', '雨傘'],
  x02: ['钥匙', '鑰匙', '钥匙子'],
  x03: ['自行车', '单车', '脚踏车', '自行車', '單車', '腳踏車'],
  x04: ['杯子', '茶杯', '马克杯', '水杯', '咖啡杯', '杯', '馬克杯'],
  x05: ['剪刀', '剪子', '剪'],
  x06: ['袜子', '袜', '短袜', '长袜', '襪子', '襪'],
  x07: ['铅笔', '鉛筆'],
  x08: ['梳子', '梳', '发梳', '木梳', '髮梳'],
  x09: ['锤子', '榔头', '铁锤', '锤', '鐵錘', '錘子', '榔頭', '鎚子'],
  x10: ['勺子', '勺', '汤匙', '匙子', '匙', '调羹', '汤勺', '湯匙', '調羹', '湯勺'],
  x11: ['鱼', '小鱼', '魚', '小魚'],
  x12: ['胡萝卜', '红萝卜', '胡蘿蔔', '紅蘿蔔', '胡罗卜', '胡蘿卜'],
  x13: ['闹钟', '钟', '时钟', '钟表', '鐘錶', '小闹钟', '鬧鐘', '時鐘', '鐘'],
  x14: ['吉他', '吉它', '木吉他', '結他', '结他'],
  x15: ['帆船', '小帆船', '船', '小船'],
  x16: ['茶壶', '水壶', '壶', '茶壺', '水壺', '壺'],
  x17: ['台灯', '桌灯', '灯', '檯燈', '台燈', '桌燈', '燈'],
  x18: ['书包', '背包', '双肩包', '書包', '背囊', '雙肩包'],
  demo: ['蘑菇', '香菇', '菇'],
  practiceA: ['冰淇淋', '冰激凌', '冰激淋', '雪糕', '甜筒', '蛋筒冰淇淋', '冰淇凌', '霜淇淋'],
  practiceB: ['气球', '氣球'],
}
export const firstLevel = (condition: Condition) => (condition === 'whole' ? 4 : 1)
export const normalize = (text: string) => text.normalize('NFKC').trim()
export const nameSyntax = /^[\u3400-\u9fff]{1,12}$/u
export function matchesName(id: string, text: string | null): boolean {
  return (
    text !== null &&
    Object.prototype.hasOwnProperty.call(objectNames, id) &&
    objectNames[id].includes(normalize(text).replace(/^一[个個把支只条條盏盞辆輛艘根双雙部枚件台臺座]/u, ''))
  )
}
function shuffle<T>(source: readonly T[], seed: string): T[] {
  let n = 2166136261
  for (const letter of seed) n = Math.imul(n ^ letter.charCodeAt(0), 16777619) >>> 0
  n ||= 1
  const out = [...source]
  for (let i = out.length - 1; i > 0; i--) {
    n ^= n << 13
    n ^= n >>> 17
    n ^= n << 5
    const j = Math.floor(((n >>> 0) / 4294967296) * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
const trios = [
  ['x01', 'x06', 'x18'],
  ['x02', 'x05', 'x08'],
  ['x04', 'x10', 'x16'],
  ['x03', 'x13', 'x14'],
  ['x07', 'x09', 'x17'],
  ['x11', 'x12', 'x15'],
]
export function formalItems(seed: string, total: number): Item[] {
  if (!seed || ![6, 12, 18].includes(total)) throw Error('Invalid object recognition form')
  const fragment: Item[] = [],
    whole: Item[] = []
  for (const trio of shuffle(trios, seed + ':groups').slice(0, total / 3)) {
    const [a, b, c] = shuffle(trio, seed + ':' + trio[0])
    fragment.push({ id: a, condition: 'fragment' }, { id: b, condition: 'fragment' })
    whole.push({ id: c, condition: 'whole' })
  }
  return [...shuffle(fragment, seed + ':fragments'), ...shuffle(whole, seed + ':whole')]
}
export const practice: Item[] = [
  { id: 'practiceA', condition: 'fragment' },
  { id: 'practiceB', condition: 'whole' },
]
