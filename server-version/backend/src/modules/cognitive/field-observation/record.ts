import { z } from 'zod'
import {
  itemOrder,
  items,
  localDate,
  orientation,
  weekdays,
  validValue,
  type FieldKey,
  type Item,
} from './protocol'
import { CognitiveScoringInputError, type ScoringTrial } from '../cognitive.types'
import { schoolConfig } from '../school-performance/config'

const code = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,47}$/)
export const observationSchema = z
  .object({
    item: z.number().int().min(1).max(3),
    status: z.enum(['observed', 'interrupted']),
    stopReason: z.enum(['student', 'equipment', 'examiner']).optional(),
    setup: z
      .object({
        kit: code,
        tasteLot: code.nullable(),
        forceMilliNewton: z.number().int().positive().max(10000).nullable(),
        hand: z.enum(['左', '右', '未确定']),
        purpose: z.enum(['现场表现测量', '个别发展评估']),
        verified: z.literal(true),
        observedAt: z.string().datetime(),
        zone: z.string().min(1).max(64),
        primary: code,
        secondary: code.nullable(),
      })
      .strict(),
    entries: z
      .array(
        z
          .object({
            id: z.string().min(1).max(32),
            status: z.enum(['observed', 'unavailable']),
            values: z.array(z.string().max(32)).max(9),
          })
          .strict(),
      )
      .max(24),
  })
  .strict()
export type Observation = z.infer<typeof observationSchema>
export type Config = z.infer<ReturnType<typeof schoolConfig>>
export interface Answer {
  item: Item
  values: string[]
  reference: string
}
const reject = (why: string): never => {
  throw new CognitiveScoringInputError(why)
}
export function validated(
  key: FieldKey,
  config: Config,
  seed: string | undefined,
  trials: ScoringTrial<Observation>[],
) {
  if (!seed || !schoolConfig(key).safeParse(config).success || trials.length !== config.totalTrials)
    return reject('冻结版本、种子或记录数不符')
  const order = itemOrder(key, seed),
    answers: Answer[] = []
  let missed = 0,
    interrupted = 0,
    firstSetup = ''
  trials.forEach((t, i) => {
    const row = observationSchema.parse(t.payload),
      setup = row.setup
    if (t.trialIndex !== i || row.item !== order[i]) reject('正式材料或次序不符')
    if (orientation(key) && setup.purpose !== '个别发展评估') reject('定向任务须在个别发展评估服务中进行')
    if (
      key === 'gestureimitation'
        ? !setup.secondary || setup.primary === setup.secondary
        : setup.secondary !== null
    )
      reject('观察者记录不符')
    if ((key === 'gratingorientation' || key === 'endstategrip') && setup.hand === '未确定')
      reject('需要核实实际施测手')
    if (
      (key === 'smelltasteid') !== (setup.tasteLot !== null) ||
      (key === 'gratingorientation') !== (setup.forceMilliNewton !== null)
    )
      reject('器材批次或标定压力记录不符')
    const setupKey = JSON.stringify([
      setup.tasteLot,
      setup.forceMilliNewton,
      setup.kit,
      setup.hand,
      setup.purpose,
      setup.primary,
      setup.secondary,
      setup.zone,
    ])
    if (i > 0 && setupKey !== firstSetup) reject('同次施测条件不一致')
    firstSetup = setupKey
    let reference: string
    try {
      reference = localDate(setup.observedAt, setup.zone)
    } catch {
      return reject('施测时区或时刻无效')
    }
    const plan = items(key, seed, row.item, setup.hand)
    if (row.status === 'interrupted') {
      // Older interrupted blocks contain no entries or reason.
      if (row.entries.length >= plan.length || (row.entries.length && !row.stopReason))
        reject('中断记录须包含已确认的开头项目及中止原因')
      interrupted++
    } else {
      if (plan.length !== row.entries.length) reject('缺少或多出逐项观察')
      if (row.stopReason) reject('完整材料不能带有中止原因')
    }
    row.entries.forEach((entry, j) => {
      const item = plan[j],
        v = entry.values
      if (entry.id !== item.id) reject('正式项目次序不符')
      if (entry.status === 'unavailable') {
        if (v.length) reject('不可观察项目须为空')
        missed++
        return
      }
      if (v.length !== item.fields.length || !item.fields.every((f, k) => validValue(f, v[k])))
        reject('观察值与项目要求不符')
      if (key === 'timeorientation') {
        const correct =
          item.id === 'date' ? reference : weekdays[new Date(reference + 'T00:00:00Z').getUTCDay()]
        if ((v[0] === correct) !== (v[1] === '独立正确')) reject('日期或星期与现场参照核对不符')
      }
      answers.push({ item, values: v, reference })
    })
  })
  return { answers, missed, interrupted }
}
