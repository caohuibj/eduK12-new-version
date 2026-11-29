// Run on an isolated app with a fresh experience assignment and a synthetic student's Playwright storage state.
// node e2e/cognitive-second-wave-browser.cjs BASE_URL STORAGE_STATE TASK ASSIGNMENT_ID [TEACHER_STORAGE_STATE]
// TASK is countingspan, mandarinphonology, sentencereadingfluency, or choicert.
// COGNITIVE_E2E_BROWSER_EXECUTABLE selects system Chromium. The reading timer and audio use real time.
const assert = require('node:assert/strict')
const { runCognitiveBrowser } = require('./helpers/cognitive-final-browser.cjs')

const button = (page, name) => page.getByRole('button', { name, exact: true })
const click = (page, name) => button(page, name).click()

async function countingSpan(page) {
  await click(page, '开始练习')
  async function count() {
    const board = page.getByRole('img', { name: '点数图形' })
    await board.waitFor()
    const number = await board.locator('[data-shape="circle"]').count()
    assert.ok(number >= 2 && number <= 7)
    await click(page, String(number))
    await click(page, '确认本屏')
    return number
  }
  async function set(length) {
    const answers = []
    for (let position = 0; position < length; position++) answers.push(await count())
    for (const value of answers) await click(page, String(value))
    await click(page, '确认回忆')
  }
  await count()
  await click(page, '继续练习')
  await count()
  await click(page, '开始顺序练习')
  await set(2)
  await click(page, '开始正式测验')
  for (let index = 0; index < 3; index++) {
    if (index) await click(page, '开始下一组')
    const prompt = page.getByText(/^第 1 \/ [234] 屏$/)
    const length = Number((await prompt.innerText()).match(/\/ (\d+) 屏$/)[1])
    await set(length)
  }
  return metrics => {
    assert.equal(metrics.validSets, 3)
    assert.equal(metrics.validPositions, 9)
    assert.equal(metrics.countCorrect, 9)
    assert.equal(metrics.recallCorrectPositions, 9)
  }
}

async function mandarin(page) {
  const options = ['第一个', '第二个', '第三个']
  await click(page, '试听声音')
  await click(page, '听清楚了')
  await click(page, '开始练习')
  async function listenAndAnswer(position, replay = false) {
    await click(page, '播放本题')
    await button(page, options[position]).waitFor()
    if (replay) {
      await click(page, '再听一次')
      await button(page, options[position]).waitFor()
    }
    assert.ok(await page.locator('audio').evaluate(audio => audio.ended && audio.duration > 0))
    await click(page, options[position])
  }
  for (const [i, position] of [2, 0, 1].entries()) {
    await listenAndAnswer(position)
    await click(page, '听练习讲解')
    await button(page, '听练习讲解').waitFor()
    assert.ok(await page.locator('audio').evaluate(audio => audio.ended))
    await click(page, i === 2 ? '开始正式测验' : '下一道练习')
  }
  for (let i = 0; i < 9; i++) await listenAndAnswer(i % 3, i === 0)
  return metrics => {
    assert.equal(metrics.validCount, 9)
    assert.equal(metrics.replayCount, 1)
    for (const condition of ['rime', 'tone', 'onset']) assert.equal(metrics[condition + 'Count'], 3)
  }
}

async function reading(page) {
  await click(page, '开始练习')
  for (const [i, name] of ['符合常识', '不符合常识'].entries()) {
    await click(page, name)
    await click(page, i === 0 ? '下一道练习' : '准备正式作答')
  }
  await click(page, '开始正式计时')
  for (const name of ['符合常识', '不符合常识', '跳过本句']) await click(page, name)
  // Keep the fourth displayed sentence unanswered through the full 60-second deadline.
  return metrics => {
    assert.equal(metrics.correctCount + metrics.errorCount, 2)
    assert.equal(metrics.effectiveSeconds, 60)
    assert.equal(metrics.skippedCount, 1)
    assert.equal(metrics.unfinishedCount, 1)
    assert.ok(Number.isFinite(metrics.netCharactersPerMinute))
  }
}

async function choiceRt(page) {
  await click(page, '开始练习')
  const target = page.locator('[data-choice-stage="target"]')
  async function respond(wrong = false) {
    await target.waitFor()
    const key = await target.getAttribute('data-choice-target')
    assert.ok(['D', 'F', 'J', 'K'].includes(key))
    await new Promise(resolve => setTimeout(resolve, 275))
    await page.keyboard.press((wrong ? (key === 'D' ? 'K' : 'D') : key).toLowerCase())
    await target.waitFor({ state: 'detached' })
  }
  for (let i = 0; i < 8; i++) {
    await respond()
    await click(page, i === 7 ? '查看练习结果' : '继续下一题')
  }
  await click(page, '开始正式测验')
  for (let block = 0; block < 4; block++) {
    await click(page, '开始本组')
    for (let i = 0; i < 8; i++) await respond(i === 2 && block === 1)
  }
  return metrics => {
    assert.equal(metrics.twoScheduled, 16)
    assert.equal(metrics.fourScheduled, 16)
    assert.equal(metrics.twoWrong + metrics.fourWrong, 1)
    assert.ok(metrics.twoValid > 0 && metrics.fourValid > 0)
    for (const condition of ['two', 'four']) {
      assert.equal(metrics[condition + 'Correct'] + metrics[condition + 'Wrong'] + metrics[condition + 'Omissions'], metrics[condition + 'Valid'])
    }
  }
}

const tasks = {
  countingspan: { run: countingSpan, envelopes: 3 },
  mandarinphonology: { run: mandarin, envelopes: 9 },
  sentencereadingfluency: { run: reading, envelopes: 1 },
  choicert: { run: choiceRt, envelopes: 32 },
}

runCognitiveBrowser(tasks).catch(error => { console.error(error); process.exitCode = 1 })
