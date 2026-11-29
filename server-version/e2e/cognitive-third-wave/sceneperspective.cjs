'use strict'
const assert = require('node:assert/strict')
const labels = ['图一', '图二', '图三', '图四']

// Read the painted landmarks and their SVG transforms. No stimulus IDs or answer indices.
async function picture(svg) {
  await svg.waitFor({ state: 'visible' })
  return svg.evaluate(node => {
    function visible(mark) {
      const rect = mark.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && mark.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    }
    const groups = Array.from(node.querySelectorAll(':scope > g > g[transform]'))
    const objects = groups.map(group => {
      const mark = group.firstElementChild
      if (!mark || !visible(mark)) throw Error('Landmark is invisible')
      const matrix = group.transform.baseVal.consolidate().matrix
      return { kind: mark.getAttribute('fill'), x: matrix.e, y: matrix.f, scale: matrix.a }
    })
    const camera = node.querySelector(':scope > g[transform]')
    const centerX = node.viewBox.baseVal.width / 2
    let position
    if (camera) {
      if (!visible(camera.querySelector('path')) || !visible(camera.querySelector('rect'))) throw Error('Camera marker is invisible')
      const { e: x, f: y } = camera.transform.baseVal.consolidate().matrix
      const dx = x - centerX, dy = y - node.viewBox.baseVal.height / 2
      position = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : (dy > 0 ? 'south' : 'north')
    }
    return { objects, centerX, position }
  })
}
const sign = n => Math.abs(n) < .005 ? 0 : Math.sign(n)
function orient(mark, side) {
  if (side === 'south') return [mark.x, -mark.y]
  if (side === 'north') return [-mark.x, mark.y]
  if (side === 'east') return [-mark.y, -mark.x]
  return [mark.y, mark.x]
}
function matches(map, photo) {
  const sorted = list => list.slice().sort((a, b) => a.kind.localeCompare(b.kind))
  const top = sorted(map.objects), shot = sorted(photo.objects)
  assert.deepEqual(shot.map(o => o.kind), top.map(o => o.kind))
  const expected = top.map(o => orient(o, map.position))
  const seen = shot.map(o => [(o.x - photo.centerX) / o.scale, -o.y])
  return expected.every((a, i) => expected.every((b, j) =>
    [0, 1].every(axis => sign(a[axis] - b[axis]) === sign(seen[i][axis] - seen[j][axis]))))
}

async function answer(page) {
  const prompt = page.locator('.untimed-choice-question')
  await prompt.getByRole('heading', { name: '哪幅图是相机拍到的？' }).waitFor({ state: 'visible' })
  const map = await picture(prompt.locator('svg.scene-map'))
  assert.ok(map.position)
  assert.equal(map.objects.length, 3)
  assert.equal(new Set(map.objects.map(o => o.kind)).size, 3)
  const matching = []
  for (const label of labels) {
    const option = prompt.getByRole('button', { name: label, exact: true })
    assert.ok(await option.isVisible())
    const photo = await picture(option.locator('svg.scene-photo'))
    if (matches(map, photo)) matching.push(label)
  }
  assert.equal(matching.length, 1, 'Exactly one photograph must match the map from the indicated observer')
  await prompt.getByRole('button', { name: matching[0], exact: true }).click()
  await prompt.getByRole('button', { name: '确认选择', exact: true }).click()
}

module.exports = { envelopes: 8, async run(page) {
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await click('开始练习')
  for (let i = 0; i < 3; i++) {
    await answer(page)
    await click(i === 2 ? '开始正式测验' : '继续练习')
  }
  for (let i = 0; i < 8; i++) await answer(page)
  return metrics => {
    assert.equal(metrics.validCount, 8)
    assert.equal(metrics.zeroCorrect, 2)
    assert.equal(metrics.quarterCorrect, 4)
    assert.equal(metrics.oppositeCorrect, 2)
    assert.equal(metrics.shiftedCount, 6)
    assert.equal(metrics.selfChoiceCount, 0)
  }
} }
