import type { Page } from 'playwright-core'
import {
  itemOrder,
  items,
  localDate,
  orientation,
  weekdays,
  type FieldKey,
} from '../../modules/cognitive/field-observation/protocol'
import type { Observation } from '../../modules/cognitive/field-observation/record'

// Real School UI delivery on an isolated synthetic assignment. All physical observations below are simulated.
export async function enterFieldObservations(page: Page, key: FieldKey, seed: string, reference: Observation) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('开始练习')
  await page
    .getByLabel(orientation(key) ? '现场参照单版本代码' : '器材型号及版本或批次代码')
    .fill(reference.setup.kit)
  if (key === 'smelltasteid') await page.getByLabel('味条批次代码').fill('QA-TASTE')
  if (key === 'gratingorientation') await page.getByLabel('器材标定接触力（毫牛顿）').fill('100')
  await page.getByLabel('主试代码', { exact: true }).fill('QA-A')
  if (key === 'gestureimitation') await page.getByLabel('独立观察者乙代码').fill('QA-B')
  if (['gratingorientation', 'endstategrip', 'nineholepeg'].includes(key))
    await page.getByLabel(key === 'nineholepeg' ? '优势手' : '本次施测手').selectOption('右')
  if (orientation(key)) await page.getByLabel('施测地时区').fill('Asia/Shanghai')
  for (const box of await page.getByRole('checkbox').all()) await box.check()
  await click('确认并开始演练')
  const formal = itemOrder(key, seed)[0]
  for (const block of [0, formal]) {
    const date = block ? localDate(new Date().toISOString(), 'Asia/Shanghai') : '2026-04-06'
    for (const item of items(key, seed, block, '右')) {
      const original = reference.entries.find((e) => e.id === item.id)
      let recorded = block && original ? original.values : undefined
      if (block && key === 'modelconstruction') recorded = item.model!.map(String)
      if (block && key === 'timeorientation')
        recorded =
          item.id === 'date'
            ? [
                new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10),
                '一般线索后正确',
              ]
            : [weekdays[new Date(date + 'T00:00:00Z').getUTCDay()], '独立正确']
      for (const [i, field] of item.fields.entries()) {
        if (key === 'gestureimitation' && i === 3) await click('锁定甲的评分并登记乙')
        const v =
          recorded?.[i] ??
          (field.date
            ? date
            : key === 'timeorientation' && item.id === 'weekday' && i === 0
              ? weekdays[new Date(date + 'T00:00:00Z').getUTCDay()]
              : field.choices
                ? i === 0 && item.answer
                  ? item.answer
                  : field.choices[0]
                : String(item.model?.[i] ?? field.range?.[0] ?? 0))
        const control = page.getByLabel(field.label, { exact: true })
        if (field.choices) await control.selectOption(v)
        else await control.fill(v)
      }
      await click('确认本项观察')
    }
    if (!block) {
      await click('准备正式测验')
      await click('开始正式测验')
    }
  }
  await click('保存本份记录')
}
