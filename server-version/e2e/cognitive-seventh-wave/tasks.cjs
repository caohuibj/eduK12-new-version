const assert = require('node:assert/strict')
const click = (page, name) => page.getByRole('button', { name, exact: true }).click({ timeout: 90000 })
async function tap(page, n) {
  await click(page, '开始播放节拍')
  await page.waitForTimeout(440)
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Space')
    if (i + 1 < n) await page.waitForTimeout(480)
  }
}
async function tapping(page) {
  await click(page, '开始练习')
  await tap(page, 8)
  await click(page, '开始正式测验')
  await tap(page, 16)
  await click(page, '保存本组记录')
  return (m) => {
    assert.equal(m.validBlocks, 1)
    assert.ok(m.pacedHits >= 2 && m.silentHits >= 2)
    assert.ok(m.estimatedAsynchronyMs === null || m.estimatedAsynchronyMs >= 0)
  }
}
async function reaches(page, n) {
  await page.getByRole('checkbox').check()
  await click(page, '显示指向区')
  const board = page.getByLabel('指向操作区')
  for (let i = 0; i < n; i++) {
    await page.locator('[data-reach-ready="true"]').waitFor()
    const rect = await board.boundingBox(),
      cx = rect.x + rect.width / 2,
      cy = rect.y + rect.height / 2,
      r = rect.width * 0.35
    const target = await board
      .locator('circle')
      .nth(1)
      .evaluate((el) => [Number(el.getAttribute('cx')) / 70, Number(el.getAttribute('cy')) / 70])
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    for (const ratio of [0.2, 0.45, 0.7, 1.02]) {
      await page.waitForTimeout(21)
      await page.mouse.move(cx + target[0] * r * ratio, cy + target[1] * r * ratio)
    }
    await page.mouse.up()
  }
}
async function rotation(page) {
  await click(page, '开始练习')
  await reaches(page, 4)
  await click(page, '开始正式测验')
  await reaches(page, 20)
  await click(page, '保存本组记录')
  return (m) => {
    assert.equal(m.validMoves, 20)
    assert.ok(Math.abs(m.adaptationDeg) < 1)
    assert.ok(Math.abs(m.aftereffectDeg) < 1)
  }
}
async function flash(page) {
  await click(page, '开始练习')
  await click(page, '试听提示音')
  await click(page, '听到 1 声')
  if (await page.getByRole('heading', { name: '检查声音输出' }).count()) {
    await click(page, '试听提示音')
    await click(page, '听到 2 声')
  }
  for (const val of [1, 2, 0]) {
    await click(page, '呈现声光')
    await click(page, val + ' 次')
  }
  await click(page, '开始正式测验')
  for (let i = 0; i < 16; i++) {
    await click(page, '呈现声光')
    await click(page, '1 次')
  }
  await click(page, '保存本组记录')
  return (m) => {
    assert.equal(m.validBlocks, 1)
    assert.ok(m.oneOneCount + m.oneTwoCount + m.twoOneCount + m.twoTwoCount > 0)
    assert.ok(m.timingExcluded <= 16)
  }
}
async function motorVisit(page, n = 4) {
  for (let i = 0; i < n; i++) {
    await click(page, '进入时段')
    await click(page, '显示序列并开始')
    const sequence = await page.getByLabel('当前序列').innerText()
    for (const key of sequence.repeat(i + 1)) await page.keyboard.press(key)
  }
  await click(page, '保存本次访次')
}
async function motorTraining(page) {
  await click(page, '开始练习')
  await click(page, '显示序列并开始')
  for (const key of '12321') await page.keyboard.press(key)
  await click(page, '准备训练')
  await motorVisit(page)
}
async function motorOnly(page) {
  await motorTraining(page)
  await click(page, '开始延迟复测')
  await page.getByRole('alert').filter({ hasText: '20 至 36 小时' }).waitFor()
  await click(page, '无法参加复测')
  await click(page, '确认仅提交训练记录')
  await click(page, '提交测验')
  return (m) => {
    assert.equal(m.initialCorrect, 1)
    assert.equal(m.finalTrainingCorrect, 4)
    assert.equal(m.retentionChange, null)
    assert.equal(m.intervalHours, null)
  }
}
module.exports = {
  rhythmtapping: { envelopes: 1, run: tapping },
  rotationadapt: { envelopes: 1, run: rotation },
  soundflash: { envelopes: 1, run: flash },
  motorretention: { envelopes: 2, run: motorOnly, timeoutMs: 240000 },
}
Object.defineProperties(module.exports, {
  motorTraining: { value: motorTraining },
  motorVisit: { value: motorVisit },
})
