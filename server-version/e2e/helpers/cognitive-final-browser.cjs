const assert = require('node:assert/strict')
const { isDeepStrictEqual } = require('node:util')
const { chromium } = require('../../backend/node_modules/playwright-core')
const { assertApiSuccess } = require('./api-response.cjs')
const { readSessionUser, sessionJsonFetch } = require('./session-auth.cjs')

const click = (page, name) => page.getByRole('button',{name,exact:true}).click()
async function runCognitiveBrowser(tasks) {
  const [base, storageState, task, assignment, teacherState] = process.argv.slice(2)
  assert.ok(base && storageState && Object.hasOwn(tasks, task) && assignment, 'Expected BASE_URL STORAGE_STATE TASK ASSIGNMENT_ID')
  const origin = new URL(base).origin
  const browser = await chromium.launch({ executablePath: process.env.COGNITIVE_E2E_BROWSER_EXECUTABLE })
  let page
  try {
    const context = await browser.newContext({ storageState, viewport: { width: 1280, height: 900 } })
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    context.setDefaultTimeout(20000)
    page = await context.newPage()
    await page.goto(origin + '/student/cognitive/assignments/' + encodeURIComponent(assignment))
    const user = await readSessionUser(page)
    assert.equal(assertApiSuccess(user.status, user.body, 'student session').role, 'STUDENT')
    await click(page, '开始/继续测评')
    await page.waitForURL(/\/sessions\/[^/]+$/)
    const endpoint = '/cognitive/sessions/' + new URL(page.url()).pathname.split('/').at(-1)
    async function readSession() {
      const response = await sessionJsonFetch(page, endpoint)
      return assertApiSuccess(response.status, response.body, 'session readback')
    }
    const started = await readSession()
    assert.equal(started.testType, task)
    assert.equal(started.profile, 'experience')
    const [response, check] = await Promise.all([
      page.waitForResponse(value => value.request().method() === 'POST' && new URL(value.url()).pathname === '/api' + endpoint + '/submit', { timeout: tasks[task].timeoutMs ?? 180000 }),
      tasks[task].run(page),
    ])
    const first = assertApiSuccess(response.status(), await response.json(), 'final submission')
    assert.equal(first.replayed, false)
    const final = response.request().postDataJSON()
    assert.deepEqual(final.trials.map(row => [row.trialIndex, row.phase]),
      Array.from({ length: tasks[task].envelopes }, (_, index) => [index, 'test']))
    await page.waitForURL(/\/result(?:\?|$)/)
    const completed = await readSession()
    assert.equal(completed.status, 'COMPLETED')
    check(completed.result.metrics, final.trials)
    const report = completed.result.report
    assert.ok(report?.title && report.reading?.popular)
    assert.equal(report.reading.reportVersion, '3.0.0')
    await page.reload()
    await page.getByLabel(report.title + '科普报告', { exact: true }).waitFor()
    assert.deepEqual((await readSession()).result, completed.result)
    const retry = await sessionJsonFetch(page, endpoint + '/submit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(final),
    })
    const replay = assertApiSuccess(retry.status, retry.body, 'replay original FINAL')
    assert.equal(replay.replayed, true)
    assert.deepEqual(replay.response.report, report)
    if (teacherState) {
      const teacher = await browser.newContext({ storageState: teacherState })
      const staff = await teacher.request.get(origin + '/api/cognitive/assignments/' + encodeURIComponent(assignment) + '/reports')
      const list = assertApiSuccess(staff.status(), await staff.json(), 'teacher report')
      assert.ok(list.records.some(row => row.reportId && isDeepStrictEqual(row.report, report)), 'Expected the same frozen report for its teacher')
      await teacher.close()
    }
    console.log(task, 'PASS', final.trials.length, 'formal records', report.title, report.qualityState)
  } catch (error) {
    if (page && !page.isClosed()) {
      const controls = await page.locator('h1,h2,[role="alert"],button').allTextContents().catch(() => [])
      console.error('Visible controls at failure:', controls.map(t => t.trim()).filter(Boolean).slice(-18).join(' / ').slice(0, 900))
    }
    throw error
  } finally {
    await browser.close()
  }
}
module.exports = { runCognitiveBrowser }
