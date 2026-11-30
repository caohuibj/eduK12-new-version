// Both invocations use the same disposable participant, browser profile, database and origin.
// The return mode uses the server's clock and can only pass in the actual 20–36 hour window.
const { chromium } = require('../backend/node_modules/playwright-core')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
const { motorTraining, motorVisit } = require('./cognitive-seventh-wave/tasks.cjs')
const { sessionJsonFetch } = require('./helpers/session-auth.cjs')
async function main() {
  const [mode, origin, account, assignment, profile] = process.argv.slice(2)
  assert.ok(['training', 'return'].includes(mode) && profile)
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.COGNITIVE_E2E_BROWSER_EXECUTABLE,
    viewport: { width: 1280, height: 900 },
  })
  const page = context.pages()[0] || (await context.newPage())
  try {
    await context.addCookies(JSON.parse(fs.readFileSync(account, 'utf8')).cookies)
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.goto(origin + '/student/cognitive/assignments/' + encodeURIComponent(assignment))
    await page.getByRole('button', { name: mode === 'return' ? /^(继续已有作答|继续测评)$/ : '开始/继续测评', exact: true }).click()
    await page.waitForURL(/\/sessions\/[^/]+$/)
    if (mode === 'training') {
      const sealed = page.waitForResponse(
        (r) => r.url().endsWith('/motor-visit') && r.request().postDataJSON()?.action === 'seal',
        { timeout: 180000 },
      )
      await motorTraining(page)
      const response = await sealed
      assert.equal(response.status(), 200)
      const c = (await response.json()).data
      assert.ok(c.sealedAt)
      console.log(
        JSON.stringify({
          sealedAt: new Date(c.sealedAt).toISOString(),
          earliest: new Date(c.sealedAt + 20 * 3600000).toISOString(),
          latest: new Date(c.sealedAt + 36 * 3600000).toISOString(),
        }),
      )
      return
    }
    const endpoint = '/cognitive/sessions/' + page.url().split('/').pop()
    await page.getByRole('button', { name: '开始延迟复测' }).click()
    await motorVisit(page)
    await page.getByRole('button', { name: '提交测验' }).click()
    await page.waitForURL(/\/result(?:\?|$)/)
    const result = (await sessionJsonFetch(page, endpoint)).body.data.result
    assert.ok(result.metrics.intervalHours >= 20 && result.metrics.intervalHours <= 36)
    assert.equal(result.metrics.retentionChange, -3)
    console.log(JSON.stringify(result.metrics))
  } catch (e) {
    console.error((await page.locator('h1,h2,[role=alert],button').allTextContents()).slice(-12))
    throw e
  } finally {
    await context.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
