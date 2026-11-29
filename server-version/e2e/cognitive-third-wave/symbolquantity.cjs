'use strict'
const assert = require('node:assert/strict')
async function run(page) {
  const click = name => page.getByRole('button', { name, exact: true }).click()
  async function answer() {
    const group = page.getByRole('group', { name: '请选择一个答案' })
    await group.waitFor()
    const prompt = page.locator('.untimed-choice-question .untimed-choice-prompt')
    if (await prompt.getByRole('heading').innerText() === '哪一组点和这个数字一样多？') {
      const target = Number(await prompt.locator('strong').innerText())
      const buttons = group.getByRole('button')
      let match = -1
      for(let i=0;i<3;i++) if(await buttons.nth(i).locator('[data-dot]').count() === target) match=i
      assert.ok(match >= 0); await buttons.nth(match).click()
    } else {
      const n = await prompt.getByRole('img', { name:'目标点阵' }).locator('[data-dot]').count()
      assert.ok(n >= 2 && n <= 9); await click('数字 ' + n)
    }
    await click('确认选择')
  }
  await click('开始练习')
  await click('我认识这些数字，也会数点')
  for(let i=0;i<4;i++) { await answer(); await click(i===3?'开始正式测验':'继续练习') }
  for(let i=0;i<16;i++) await answer()
  return metrics => {
    assert.equal(metrics.numberToDotsValid,8); assert.equal(metrics.dotsToNumberValid,8)
    assert.equal(metrics.numberToDotsAccuracy,1); assert.equal(metrics.dotsToNumberAccuracy,1)
  }
}
module.exports={run,envelopes:16}
