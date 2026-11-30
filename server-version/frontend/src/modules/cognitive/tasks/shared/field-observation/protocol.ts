import { shuffled } from '../block-activities/protocol'

export const fieldKeys = [
  'gratingorientation',
  'smelltasteid',
  'gestureimitation',
  'endstategrip',
  'nineholepeg',
  'timeorientation',
  'placeorientation',
  'personorientation',
  'modelconstruction',
] as const
export type FieldKey = (typeof fieldKeys)[number]
export const isFieldKey = (key: string): key is FieldKey => (fieldKeys as readonly string[]).includes(key)
export const orientation = (key: FieldKey) =>
  ['timeorientation', 'placeorientation', 'personorientation'].includes(key)
export const singleBlock = (key: FieldKey) => orientation(key) || key === 'nineholepeg'
export const material = (key: FieldKey) => key + '-onsite-v1'
export const itemOrder = (key: FieldKey, seed: string) => shuffled([1, 2, 3], seed, material(key))
export interface Field {
  label: string
  choices?: string[]
  range?: [number, number]
  date?: boolean
}
export interface Item {
  id: string
  group: string
  prompt: string
  fields: Field[]
  answer?: string
  model?: number[]
}
const choice = (label: string, choices: string[]): Field => ({ label, choices })
const integer = (label: string, max: number): Field => ({ label, range: [0, max] })
const cue = ['独立正确', '一般线索后正确', '给出选项后正确', '仍未正确或未作答']
export const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
export function localDate(iso: string, zone: string) {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso))
  return ['year', 'month', 'day'].map((k) => p.find((v) => v.type === k)?.value).join('-')
}
export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const ms = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
}
export function validValue(f: Field, v: string) {
  if (f.choices) return f.choices.includes(v)
  if (f.date) return v === '不知道' || validDate(v)
  return !!f.range && /^\d{1,5}$/.test(v) && Number(v) >= f.range[0] && Number(v) <= f.range[1]
}
export function items(key: FieldKey, seed: string, block: number, hand: string): Item[] {
  const practice = block === 0,
    lane = material(key) + '/' + block
  const mix = (rows: Item[]) => shuffled(rows, seed, lane)
  if (key === 'gratingorientation') {
    const widths = practice ? ['3.0'] : ['0.75', '1.25', '2.00'],
      directions = ['沿指长', '横过手指']
    return mix(
      widths.flatMap((w) =>
        Array.from({ length: practice ? 2 : 8 }, (_, i) => ({
          id: w + '/' + i,
          group: w,
          answer: directions[i % 2],
          prompt: '使用 ' + w + ' mm 光栅，以「' + directions[i % 2] + '」方向接触指腹。移开后记录学生的选择。',
          fields: [choice('学生报告的方向', directions)],
        })),
      ),
    )
  }
  if (key === 'smelltasteid') {
    const channels = [
      ['气味', ['橙', '薄荷', '咖啡', '玫瑰']],
      ['味质', ['甜', '咸', '酸', '苦']],
    ] as const
    return channels.flatMap(([group, options]) =>
      mix(
        (practice ? (group === '气味' ? ['香草'] : ['鲜']) : [...options]).map((a, i) => ({
          id: group + i,
          group,
          answer: a,
          prompt: '遮住标签，呈现带编号的' + group + '材料「' + a + '」。核对用名；请学生独立指出一个选项。',
          fields: [choice('学生选项', practice ? [a, '其他'] : [...options])],
        })),
      ),
    )
  }
  if (key === 'gestureimitation') {
    const examples = practice
      ? [['示教', '伸出手掌，掌心朝前，再握拳。']]
      : [
          ['有意义', '挥手告别：五指伸开，掌心朝外，左右摆动两次。'],
          ['有意义', '招手：四指并拢，掌心向上，四指合拢两次。'],
          ['有意义', '竖拇指：四指握拳，拇指朝上，从握拳转为伸拇指。'],
          ['无意义', '食指和中指并拢伸出，掌心朝下，先外移再收回。'],
          ['无意义', '拇指与小指伸开，掌心朝内，先抬起再下移。'],
          ['无意义', '四指平伸、拇指内收，手背朝前，先向侧方转再复位。'],
        ]
    return mix(
      examples.map(([group, prompt], i) => ({
        id: 'g' + i,
        group,
        prompt,
        fields: ['观察者甲', '观察者乙'].flatMap((r) =>
          ['手形', '方向', '动作顺序'].map((d) => choice(r + ' · ' + d, ['符合', '不符合'])),
        ),
      })),
    )
  }
  if (key === 'endstategrip')
    return mix(
      Array.from({ length: practice ? 1 : 8 }, (_, i) => {
        const target = i % 2 ? '蓝' : '红',
          left = i % 4 < 2 ? '红' : '蓝'
        return {
          id: 'r' + i,
          group: target,
          answer: target === '红' ? '蓝' : '红',
          prompt: '杆左端为' + left + '色。要求把' + target + '端向下插入。先记录起手拇指朝向，再观察后续。',
          fields: [
            choice('起手时拇指朝向', ['红', '蓝']),
            choice('是否中途换握', ['否', '是']),
            choice('指定端插入', ['成功', '未成功']),
          ],
        }
      }),
    )
  if (key === 'nineholepeg')
    return (
      practice
        ? ['练习手']
        : hand === '左'
          ? ['左', '右']
          : hand === '右'
            ? ['右', '左']
            : shuffled(['左', '右'], seed, lane)
    ).map((h) => ({
      id: 'peg' + h,
      group: h,
      prompt: practice
        ? '用示教孔插入再取回两根插柱。'
        : h + '手从首次触柱到最后一柱回盘，按固定顺序完成九根的插入及取回。',
      fields: [
        { label: '秒表读数（百分之一秒，例如 21.35 秒填 2135）', range: [1, 60000] },
        integer('掉落次数', 99),
      ],
    }))
  if (key === 'timeorientation')
    return [
      {
        id: 'date',
        group: '日期',
        prompt: practice
          ? '以虚构日期 2026 年 4 月 6 日演练，说明可以回答不知道。'
          : '今天是几月几日，哪一年？记录首次回答，若错误再依次给线索与选项。',
        fields: [{ label: '首次回答的完整日期或不知道', date: true }, choice('达到正确的提示级别', cue)],
      },
      {
        id: 'weekday',
        group: '星期',
        prompt: practice ? '演练给定日期是星期几。' : '今天星期几？先记录独立回答，再按需给予提示。',
        fields: [choice('首次回答的星期', [...weekdays, '不知道']), choice('达到正确的提示级别', cue)],
      },
    ]
  if (key === 'placeorientation' || key === 'personorientation') {
    const prompts =
      key === 'placeorientation'
        ? ['这是一处什么场所？', '我们现在所在的这间房间是做什么用的？']
        : ['你通常怎么称呼自己？', '这位熟悉的人与你是什么关系？']
    return prompts.map((p, i) => ({
      id: 'ref' + i,
      group: String(i),
      prompt: practice ? '在虚构示例中演练核实参照和提示等级。' : p,
      fields: [choice('对照已核实的真实参照，达到正确的提示级别', cue)],
    }))
  }
  const patterns = [
    [0, 0, 0, 1, 1, 0, 0, 0, 0],
    [0, 1, 0, 0, 1, 1, 0, 0, 2],
    [2, 1, 0, 0, 1, 1, 0, 0, 0],
    [0, 0, 1, 0, 2, 1, 1, 1, 0],
  ]
  const model = patterns[block]
  return [
    {
      id: 'm' + block,
      group: '构造',
      model,
      prompt:
        '按行摆出主试模型（从远到近，每行从左到右），两板前方标记一致。待学生完成后登记其各格实际层高。模型：' +
        [0, 3, 6].map((x) => model.slice(x, x + 3).join(' ')).join(' / '),
      fields: model.map((_, i) =>
        integer('第' + (Math.floor(i / 3) + 1) + '行第' + ((i % 3) + 1) + '格层高', 3),
      ),
    },
  ]
}
