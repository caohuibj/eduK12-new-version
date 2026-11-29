const assert = require('node:assert/strict')
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
async function pick(page, wrong = false) {
  // The target is only present for 250 ms. Sample the active drawing on its frame and
  // keep this exact board until its response has been accepted and the element removed.
  const handle = await page.waitForFunction(
    () => {
      const board = document.querySelector('[data-dot-trial][data-stage="array"]')
      return board || false
    },
    undefined,
    { polling: 'raf', timeout: 10000 },
  )
  try {
    const [left, right] = await handle.evaluate((board) =>
      ['left', 'right'].map(
        (side) => board.querySelectorAll('[data-array-side="' + side + '"] circle').length,
      ),
    )
    assert.notEqual(left, right)
    await page.waitForFunction((board) => board.isConnected && board.dataset.stage === 'answer', handle, {
      polling: 'raf',
      timeout: 5000,
    })
    await page.keyboard.press(left > right !== wrong ? 'f' : 'j')
    await page.waitForFunction((board) => !board.isConnected, handle, { polling: 'raf', timeout: 10000 })
  } finally {
    await handle.dispose()
  }
}
async function run(page) {
  await click(page, '开始练习')
  for (let i = 0; i < 4; i++) {
    await pick(page)
    await click(page, i === 3 ? '查看练习结果' : '继续练习')
  }
  await click(page, '开始正式测验')
  for (let i = 0; i < 24; i++) {
    if (i && i % 6 === 0) await click(page, '继续正式测验')
    try {
      await pick(page, i === 2)
    } catch (error) {
      throw Error('正式第 ' + (i + 1) + ' 题：' + (await page.locator('body').innerText()), { cause: error })
    }
  }
  return (metrics) => {
    assert.equal(metrics.scheduledCount, 24)
    assert.equal(metrics.answeredCount, metrics.validCount)
    assert.equal(metrics.omissions, 0)
    assert.equal(metrics.halfCount + metrics.twoThirdsCount + metrics.threeQuartersCount, metrics.validCount)
    assert.equal(
      metrics.sameSizeCount + metrics.sameAreaCount + metrics.reverseAreaCount + metrics.largerDotsCount,
      metrics.validCount,
    )
    assert.equal(metrics.interruptedCount, 0)
    assert.equal(metrics.prematureCount, 0)
    assert.ok(metrics.validCount >= 20)
    assert.ok(metrics.correctCount >= metrics.validCount - 1)
    assert.ok(Math.abs(metrics.medianExposureMs - 250) <= 40)
  }
}
module.exports = { run, envelopes: 24 }
