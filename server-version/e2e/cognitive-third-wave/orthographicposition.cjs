'use strict'
const assert = require('node:assert/strict')
// First strokes identify the eight conventional components drawn in the visible stimulus.
const usualSlot = {
  'M28 12 Q42 18 50 29': 'left', 'M27 30 Q24 46 16 55': 'left',
  'M29 24 V65': 'right', 'M25 14 H77 V61 Q76 68 60 61': 'right',
  'M44 10 Q52 14 58 26': 'top', 'M8 52 H92': 'top',
  'M18 34 Q16 61 7 76': 'bottom', 'M17 25 V73': 'bottom',
}

async function answer(page) {
  const prompt = page.locator('.untimed-choice-question')
  await prompt.getByRole('heading', { name: '部件的位置合适吗？' }).waitFor({ state: 'visible' })
  const glyph = prompt.getByRole('img', { name: '待判断的位置组合图形' })
  await glyph.waitFor({ state: 'visible' })
  const parts = await glyph.evaluate(svg => Array.from(svg.querySelectorAll(':scope > g')).map(group => {
    const rect = group.getBoundingClientRect()
    const strokes = Array.from(group.querySelectorAll('path'))
    if (!rect.width || !rect.height || !strokes.every(path => path.getTotalLength() > 0 &&
      path.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && getComputedStyle(path).stroke !== 'none')) {
      throw Error('Expected visible, inked strokes in both parts')
    }
    return { strokes: strokes.map(p => p.getAttribute('d')), x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }))
  assert.equal(parts.length, 2)
  const anchor = parts.find(part => Object.hasOwn(usualSlot, part.strokes[0]))
  assert.ok(anchor && anchor.strokes.length >= 2)
  const carrier = parts.find(p => p !== anchor)
  assert.ok(carrier.strokes.length >= 6)
  const dx = anchor.x - carrier.x, dy = anchor.y - carrier.y
  const slot = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom')
  assert.ok(Math.max(Math.abs(dx), Math.abs(dy)) > 8, 'Components must be spatially separated')
  for (const label of ['位置合适', '位置不合适']) {
    assert.ok(await prompt.getByRole('button', { name: label, exact: true }).isVisible())
  }
  const label = slot === usualSlot[anchor.strokes[0]] ? '位置合适' : '位置不合适'
  await prompt.getByRole('button', { name: label, exact: true }).click()
  await prompt.getByRole('button', { name: '确认选择', exact: true }).click()
}

module.exports = { envelopes: 8, async run(page) {
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await click('开始练习')
  for (let i = 0; i < 4; i++) {
    await answer(page)
    await click(i === 3 ? '开始正式测验' : '继续练习')
  }
  for (let i = 0; i < 8; i++) await answer(page)
  return metrics => {
    assert.equal(metrics.validCount, 8)
    assert.equal(metrics.horizontalCount, 4)
    assert.equal(metrics.verticalCount, 4)
    assert.equal(metrics.horizontalAccuracy, 1)
    assert.equal(metrics.verticalAccuracy, 1)
    assert.equal(metrics.illegalCount, 4)
    assert.equal(metrics.illegalAccepted, 0)
    assert.equal(metrics.illegalAcceptanceRate, 0)
  }
} }
