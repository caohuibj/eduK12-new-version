'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const load = require('node:module').createRequire(path.resolve(__dirname, '../../backend/package.json'))
load('tsx/cjs')
const { planFor, position } = load('./src/modules/cognitive/tasks/mot/protocol.ts')
const { sessionJsonFetch } = require('../helpers/session-auth.cjs')
async function run(page) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const session = (
    await sessionJsonFetch(page, '/cognitive/sessions/' + new URL(page.url()).pathname.split('/').at(-1))
  ).body.data
  await click('设置观看距离')
  await page.getByLabel('眼睛到屏幕的距离（厘米）').fill('40')
  await page.getByRole('checkbox').check()
  await click('确认校准')
  let retries = 0
  for (let n = 0; n < 11; n++) {
    const plan = planFor(session.config, session.randomSeed, n < 2 ? n : n - 2, n < 2)
    await click('开始本轮追踪')
    // Inspect the actual canvas. Only the target centres are white in the red cue rings,
    // every object centre is dark at the first cue, and no red pixels survive into motion.
    const canvas = page.locator('.mot-field canvas')
    const cues = await canvas.evaluate((el, points) => {
      const { width, height } = el,
        ctx = el.getContext('2d'),
        data = ctx.getImageData(0, 0, width, height).data
      return points.map(({ x, y }) => {
        const i = 4 * (Math.round((y * height) / 12) * width + Math.round((x * width) / 12))
        return data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225
          ? 'ring'
          : data[i] < 55 && data[i + 1] < 55 && data[i + 2] < 55
            ? 'plain'
            : 'missing'
      })
    }, plan.objects)
    assert.equal(cues.includes('missing'), false)
    assert.deepEqual(
      cues.flatMap((s, i) => (s === 'ring' ? [i] : [])),
      plan.targetIds,
    )
    await page.getByRole('heading', { name: '继续追踪' }).waitFor()
    const movement = await canvas.evaluate(async (el) => {
      const ctx = el.getContext('2d'),
        read = () => ctx.getImageData(0, 0, el.width, el.height).data
      const before = read()
      await new Promise((resolve) => setTimeout(resolve, 140))
      const after = read()
      let changed = 0,
        dark = 0,
        red = 0
      for (let i = 0; i < before.length; i += 4) {
        if (before[i] !== after[i]) changed++
        if (after[i] < 60) dark++
        if (after[i] > 170 && after[i + 1] < 130) red++
      }
      return { changed, dark, red }
    })
    assert.ok(movement.changed > 100 && movement.dark > 100)
    assert.equal(movement.red, 0)
    // A 500-ms phase can fall between remote locator polls. Sample its actual canvas
    // synchronously when the browser commits the phase, then await the lasting probe UI.
    await canvas.evaluate((el) => {
      window.__motMaskEvidence = null
      const root = el.closest('.mot-round'),
        ctx = el.getContext('2d')
      const watcher = new MutationObserver(() => {
        if (
          el.getAttribute('aria-label') !== '画面遮盖' ||
          root.querySelector('h2')?.textContent !== '等小球再出现'
        )
          return
        watcher.disconnect()
        const data = ctx.getImageData(0, 0, el.width, el.height).data
        let light = 0,
          dark = 0
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] === 227 && data[i + 1] === 230 && data[i + 2] === 232) light++
          if (data[i] === 170 && data[i + 1] === 178 && data[i + 2] === 182) dark++
        }
        window.__motMaskEvidence = {
          light,
          dark,
          probeCount: root.querySelectorAll('.mot-probe').length,
          visible: !el.hidden,
        }
      })
      watcher.observe(root, { childList: true, characterData: true, attributes: true, subtree: true })
    })
    await page.getByRole('heading', { name: '选出刚才追踪的小球' }).waitFor({ timeout: 15000 })
    const evidence = await page.evaluate(() => window.__motMaskEvidence)
    assert.ok(
      evidence?.visible && evidence.light > 100 && evidence.dark > 100 && !evidence.probeCount,
      '实际呈现棋盘遮罩时尚未显示球号',
    )
    assert.equal(await page.locator('.mot-probe').count(), 10)
    for (const id of plan.targetIds) {
      const p = position(plan.objects[id], session.config.motionMs),
        button = page.getByRole('button', { name: '球 ' + (plan.labels[id] + 1), exact: true })
      const mismatch = await button.evaluate((el, where) => {
        const cell = el.getBoundingClientRect(),
          field = el.parentElement.getBoundingClientRect()
        return Math.hypot(
          ((cell.x + cell.width / 2 - field.x) / field.width) * 12 - where.x,
          ((cell.y + cell.height / 2 - field.y) / field.height) * 12 - where.y,
        )
      }, p)
      assert.ok(mismatch < 0.035)
      await button.click()
    }
    await click('确认所选小球')
    if (n < 2) {
      const redo = page.getByRole('button', { name: '重做本轮练习' })
      if (await redo.isVisible()) {
        assert.ok(++retries <= 3, 'display was repeatedly unable to present the practice motion')
        await redo.click()
        n--
      } else await click(n === 0 ? '下一轮练习' : '准备正式追踪')
    }
  }
  return (metrics) => {
    assert.ok(metrics.validTrials >= 1)
    assert.equal(metrics.unseenTrials, 0)
    assert.equal(metrics.validTrials + metrics.excludedTrials, 9)
    assert.equal(metrics.trackedRate, 1)
    assert.equal(metrics.trackedCount, metrics.targetCount)
    assert.equal(metrics.load2Valid + metrics.load3Valid + metrics.load5Valid, metrics.validTrials)
  }
}
module.exports = { run, envelopes: 9 }
