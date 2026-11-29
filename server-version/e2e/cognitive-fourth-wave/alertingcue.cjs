'use strict'
const assert = require('node:assert/strict')
async function run(page) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const counts = { warned: 0, unwarned: 0 }
  // Capture only the painted, non-hidden cue from its own board while it is on screen.
  await page.evaluate(() => {
    window.__visibleSequenceCues = new WeakMap()
    new MutationObserver((records) => {
      for (const record of records) {
        const board = record.target
        if (board.dataset?.sequenceStage !== 'cue') continue
        const cue = board.querySelector('[data-stimulus="cue"]')
        if (cue && cue.getBoundingClientRect().width > 0 && getComputedStyle(cue).visibility === 'visible')
          window.__visibleSequenceCues.set(board, cue.innerText.trim())
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-sequence-stage'] })
  })
  await click('开始练习')
  async function answer(formal) {
    const board = page.locator('[data-sequence-stage="target"]')
    const stimulus = board.locator('[data-stimulus="target"]')
    await stimulus.waitFor({ state: 'visible' })
    const cue = await board.evaluate((el) => window.__visibleSequenceCues.get(el))
    const probe = (await stimulus.innerText()).trim()
    assert.ok(['○', '+'].includes(cue), 'Central non-spatial cue was displayed')
    assert.ok(['←', '→'].includes(probe))
    if (formal) counts[cue === '○' ? 'warned' : 'unwarned']++
    const left = probe === '←'
    await page.waitForTimeout(240)
    const previous = await board.elementHandle()
    await page.keyboard.press(left ? 'ArrowLeft' : 'ArrowRight')
    await page.waitForFunction((node) => !node.isConnected || node.dataset.sequenceStage !== 'target', previous)
    await previous.dispose()
  }
  for (let i = 0; i < 4; i++) {
    await answer(false)
    await click(i === 3 ? '开始正式测验' : '继续练习')
  }
  for (let i = 0; i < 24; i++) await answer(true)
  assert.deepEqual(counts, { warned: 12, unwarned: 12 })
  return (metrics) => {
    assert.equal(metrics.answeredCount, 24)
    assert.equal(metrics.omissionCount, 0)
    assert.equal(metrics.errorCount, 0)
    assert.equal(metrics.matchedCells, 12)
    assert.ok(Number.isFinite(metrics.alertingBenefitMs))
  }
}
module.exports = { run, envelopes: 24, timeoutMs: 240000 }
