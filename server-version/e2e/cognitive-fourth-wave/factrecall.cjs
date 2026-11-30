const assert = require('node:assert/strict')
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const common = {
  l01: '太阳',
  l02: '水',
  l03: '鼻子',
  l04: '体温计',
  l05: '橡皮',
  l06: '针',
  l07: '7天',
  l08: '十二个月',
  l09: '60',
  l10: '四条',
  l11: '南',
  l12: '五颗',
  m01: '太平洋',
  m02: '肺',
  m03: '蒸发',
  m04: '温度计',
  m05: '放大镜',
  m06: '量角器',
  m07: '100',
  m08: '二十四',
  m09: '七月',
  m10: '北京',
  m11: '北',
  m12: '三个',
  u01: '地球',
  u02: '光合作用',
  u03: '液化',
  u04: '显微镜',
  u05: '量筒',
  u06: '天平',
  u07: '1000',
  u08: '29',
  u09: '九十度',
  u10: '赤道',
  u11: '比例尺',
  u12: '天然卫星',
}
async function enter(p, v) {
  await click(p, '想到了')
  await p.getByRole('textbox', { name: '请输入刚才想到的答案' }).fill(v)
  await click(p, '确认答案')
}
async function run(p) {
  await click(p, '开始练习')
  await enter(p, '晚上')
  await click(p, '开始正式测验')
  for (let i = 0; i < 4; i++) {
    if (i) await click(p, '阅读下一题')
    const id = await p.locator('[data-recall-item]').getAttribute('data-recall-item')
    assert.ok(common[id])
    if (i === 1) await click(p, '想不起来')
    else await enter(p, i === 2 ? '云朵' : common[id])
  }
  return (m) => {
    assert.equal(m.correctCount, 2)
    assert.equal(m.validCount, 4)
    assert.equal(m.unansweredCount, 1)
    assert.equal(m.unmatchedCount, 1)
    assert.equal(m.recallAccuracy, 0.5)
    assert.ok(m.medianRecallMs >= 0 && m.medianEntryMs >= 0)
  }
}
module.exports = { run, envelopes: 4 }
