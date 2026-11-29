'use strict'
const assert = require('node:assert/strict')

async function run(page) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  async function answer() {
    const read = async (side) => {
      const target = page.getByRole('img', { name: new RegExp('^' + side + '边分数 ') })
      await target.waitFor()
      const [n, d] = (await target.getAttribute('aria-label')).split(' ').pop().split('/').map(Number)
      assert.ok(n > 0 && n < d)
      return [n, d]
    }
    const [left, right] = await Promise.all([read('左'), read('右')])
    const cross = left[0] * right[1] - right[0] * left[1]
    await click(cross === 0 ? '相等' : cross > 0 ? '左边较大' : '右边较大')
    await click('确认选择')
  }
  await click('开始练习')
  await click('学过，继续')
  for (let i = 0; i < 5; i++) {
    await answer()
    await click(i === 4 ? '开始正式测验' : '继续练习')
  }
  for (let i = 0; i < 10; i++) await answer()
  return metrics => {
    assert.equal(metrics.validTrials, 10)
    assert.equal(metrics.correctTrials, 10)
    assert.equal(metrics.magnitudeAccuracy, 1)
    assert.equal(metrics.equivalenceAccuracy, 1)
  }
}
module.exports = { run, envelopes: 10 }
