// Run against an isolated app with the cognitive frontend and API enabled.
// Use a fresh published experience assignment and a Playwright storage state for its synthetic student.
// node e2e/cognitive-first-wave-browser.cjs BASE_URL STORAGE_STATE TASK ASSIGNMENT_ID
// TASK is ant, perceptual-confidence or enumeration. Set COGNITIVE_E2E_BROWSER_EXECUTABLE for system Chromium.
// Runs in real time. Enumeration supplies synthetic calibration measurements; this does not calibrate a device.
const assert = require('node:assert/strict')
const { chromium } = require('../backend/node_modules/playwright-core')
const { assertApiSuccess } = require('./helpers/api-response.cjs')
const { sessionJsonFetch, readSessionUser } = require('./helpers/session-auth.cjs')

const button = (page, name) => page.getByRole('button', { name, exact: true })
const experienceTrials = { ant: 48, 'perceptual-confidence': 12, enumeration: 25 }

async function runAnt(page) {
  await button(page, '开始练习').click()
  const target = page.locator('[data-ant-stage="target"]')
  async function respond(wrong) {
    await target.waitFor()
    const arrows = (await target.locator('.ant-target').innerText()).trim().split(/\s+/)
    const center = arrows[Math.floor(arrows.length / 2)]
    assert.ok(center === '←' || center === '→')
    // The protocol treats responses below 150 ms as anticipations.
    await new Promise(resolve => setTimeout(resolve, 300))
    await page.keyboard.press((center === '←') !== wrong ? 'ArrowLeft' : 'ArrowRight')
    await target.waitFor({ state: 'detached' })
  }
  for (let index = 0; index < 8; index++) {
    await respond(false)
    await button(page, index === 7 ? '查看练习结果' : '继续下一题').click()
  }
  await button(page, '开始正式测验').click()
  for (let index = 0; index < experienceTrials.ant; index++) await respond(index === 7 || index === 29)
}

async function runConfidence(page) {
  await button(page, '开始练习').click()
  async function respond(right, rating) {
    await button(page, '右边').waitFor()
    await page.keyboard.press(right ? 'ArrowRight' : 'ArrowLeft')
    await page.locator('button[data-response="' + rating + '"]').waitFor()
    await page.keyboard.press('Digit' + rating)
  }
  for (const [index, right] of [true, false, false, true].entries()) {
    await respond(right, 3)
    await button(page, index === 3 ? '开始正式测验' : '下一道练习').click()
  }
  for (let index = 0; index < experienceTrials['perceptual-confidence']; index++) {
    await respond(index % 3 !== 0, index % 4 + 1)
  }
}

async function runEnumeration(page) {
  await button(page, '查看屏幕设置').click()
  await page.getByRole('spinbutton', { name: /眼睛到屏幕的距离（厘米）/ }).fill('40')
  await page.getByRole('checkbox', { name: /我已实际测量/ }).check()
  await button(page, '确认校准').click()
  async function respond(practice, quantity) {
    await button(page, practice ? '开始本轮练习' : '开始本轮作答').click()
    const slider = page.getByRole('slider')
    await slider.waitFor()
    await slider.focus()
    await page.keyboard.press('Home')
    for (let value = 1; value < quantity; value++) await page.keyboard.press('ArrowRight')
    await button(page, '确认点数').press('Enter')
  }
  for (let index = 0; index < 3; index++) {
    await respond(true, index + 3)
    await button(page, index === 2 ? '进入正式作答' : '下一轮练习').click()
  }
  for (let index = 0; index < experienceTrials.enumeration; index++) await respond(false, 5 + index % 5)
}

async function main() {
  const [base, storageState, task, assignment] = process.argv.slice(2)
  const runTask = { ant: runAnt, enumeration: runEnumeration, 'perceptual-confidence': runConfidence }[task]
  assert.ok(base && storageState && runTask && assignment, 'Expected BASE_URL STORAGE_STATE TASK ASSIGNMENT_ID')
  const origin = new URL(base).origin
  const browser = await chromium.launch({ executablePath: process.env.COGNITIVE_E2E_BROWSER_EXECUTABLE })
  try {
    const context = await browser.newContext({ storageState, viewport: { width: 1360, height: 900 } })
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      return url.origin === origin ? route.continue() : route.abort()
    })
    const page = await context.newPage()
    await page.goto(origin + '/student/cognitive/assignments/' + encodeURIComponent(assignment))
    const user = await readSessionUser(page)
    assert.equal(assertApiSuccess(user.status, user.body, 'student session').role, 'STUDENT')
    await button(page, '开始/继续测评').click()
    await page.waitForURL(/\/sessions\/[^/]+$/)
    const endpoint = '/cognitive/sessions/' + new URL(page.url()).pathname.split('/').at(-1)
    async function readSession() {
      const response = await sessionJsonFetch(page, endpoint)
      return assertApiSuccess(response.status, response.body, 'cognitive session')
    }
    const started = await readSession()
    assert.equal(started.testType, task)
    assert.equal(started.profile, 'experience')
    const [submitted] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api' + endpoint + '/submit'
        && response.request().method() === 'POST', { timeout: 360_000 }),
      runTask(page),
    ])
    assert.equal(submitted.status(), 200)
    const trials = submitted.request().postDataJSON().trials
    assert.deepEqual(trials.map(row => [row.trialIndex, row.phase]),
      Array.from({ length: experienceTrials[task] }, (_, index) => [index, 'test']))
    await page.waitForURL(/\/result(?:\?|$)/)
    const completed = await readSession()
    assert.equal(completed.status, 'COMPLETED')
    assert.equal(completed.engineVersion, started.engineVersion)
    const report = completed.result.report
    assert.ok(report.title && report.reading.popular)
    await page.reload()
    await page.getByLabel(report.title + '科普报告', { exact: true }).waitFor()
    assert.deepEqual((await readSession()).result, completed.result)
    console.log(task, 'PASS', trials.length, 'formal trials;', report.title, report.qualityState)
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
