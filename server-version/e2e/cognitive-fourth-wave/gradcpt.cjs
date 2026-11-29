'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const directory = path.resolve(__dirname, '../../frontend/src/modules/cognitive/tasks/gradcpt/assets')
const hashes = Object.fromEntries(
  fs
    .readdirSync(directory)
    .filter((f) => f.endsWith('.png'))
    .map((name) => [
      crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(directory, name)))
        .digest('hex'),
      name,
    ]),
)
async function run(page) {
  const errors = []
  const onError = (error) => {
    if (errors.length < 5) errors.push(String(error.stack || error))
  }
  const onConsole = (message) => {
    if (message.type() === 'error' && errors.length < 5) errors.push(message.text())
  }
  page.on('pageerror', onError)
  page.on('console', onConsole)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  // Identify the visible photograph from its original licensed bytes. The task does not expose answer keys or target labels in its rendering.
  await page.evaluate((hashes) => {
    const cache = new Map()
    let prev = '',
      busy = false
    window.__gradReact = async () => {
      if (busy) return
      const im = document.querySelector('.grad-pictures img:last-child')
      if (!im || !im.src || Number(im.style.opacity) < 0.865 || Number(im.style.opacity) > 0.985) return
      if (prev === im.src) return
      busy = true
      try {
        const src = im.src
        let name = cache.get(src)
        if (!name) {
          const bytes = await (await fetch(src)).arrayBuffer(),
            digest = await crypto.subtle.digest('SHA-256', bytes)
          name = hashes[Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')]
          cache.set(src, name)
        }
        if (im.src !== src) return
        prev = src
        if (name && name.startsWith('city')) {
          await window.__gradPress()
        }
      } finally {
        busy = false
      }
    }
    window.__gradTimer = setInterval(() => {
      void window.__gradReact()
    }, 20)
  }, hashes)
  await page.exposeFunction('__gradPress', async () => page.keyboard.press('Space'))
  await click('开始练习')
  try {
    let retries = 0
    for (let i = 0; i < 8; i++) {
      const name = i === 7 ? '查看练习结果' : '下一张练习'
      const next = page.getByRole('button', { name, exact: true }),
        retry = page.getByRole('button', { name: '重做本张练习' })
      try {
        await next.or(retry).waitFor({ timeout: 15000 })
      } catch (error) {
        const visible = await page
          .locator('.grad-task')
          .innerText()
          .catch(() => '(unavailable)')
        throw Error(
          '练习 ' + (i + 1) + ' 未给出反馈。画面 ' + visible + '。运行错误 ' + JSON.stringify(errors),
          { cause: error },
        )
      }
      if (await retry.isVisible()) {
        assert.ok(++retries <= 3, 'practice was repeatedly interrupted')
        await retry.click()
        i--
      } else await next.click()
    }
    await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/submit'), {
        timeout: 140000,
      }),
      click('开始连续看片'),
    ])
  } finally {
    page.off('pageerror', onError)
    page.off('console', onConsole)
    await page.evaluate(() => clearInterval(window.__gradTimer)).catch(() => {})
  }
  return (metrics) => {
    assert.equal(metrics.goCount, 90)
    assert.equal(metrics.noGoCount, 10)
    assert.equal(metrics.missingCount, 0)
    assert.ok(metrics.hitCount >= 75)
    assert.ok(metrics.medianRtMs > 0)
    assert.ok(metrics.rtSdMs >= 0)
    assert.ok(metrics.maxFrameGapMs < 400)
  }
}
module.exports = { run, envelopes: 1 }
