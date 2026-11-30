'use strict'
const assert = require('node:assert/strict')
const published = require('../../frontend/src/modules/cognitive/tasks/beliefaccess/stories.json')
const { click, visibleStory, answerQuestion } = require('./reasoning-stimulus.cjs')
const answers = {"l01":[0,0,1],"l02":[1,1,0],"l03":[2,0,0],"l04":[0,1,1],"l05":[1,0,1],"l06":[2,0,1],"l07":[0,1,1],"l08":[1,1,0],"h01":[0,1,0],"h02":[1,0,1],"h03":[2,1,0],"h04":[0,1,0],"h05":[1,0,1],"h06":[2,0,0],"h07":[0,1,0],"h08":[1,1,0]}

async function perform(page, candidates, index) {
  const item = await visibleStory(page, candidates)
  const practice = item === published.practice
  const picks = practice ? [...published.practice.answers] : [...answers[item.id]]
  await click(page, '读好了，开始回答')
  assert.equal(await page.getByText(item.story, { exact: true }).isVisible(), false)
  if (index === 0) picks[1] = 1 - picks[1]
  if (index === 1) picks[0] = (picks[0] + 1) % 3
  if (index === 2) picks[2] = null
  assert.equal(item.questions.length, 3)
  for (const [i, question] of item.questions.entries()) {
    assert.equal(await page.getByText(item.story, { exact: true }).isVisible(), false)
    await answerQuestion(page, question, picks[i])
  }
  return item.id
}

async function run(page) {
  await click(page, '开始练习')
  await perform(page, [published.practice], -1)
  await click(page, '开始正式测验')
  const seen = new Set()
  for (let i = 0; i < 4; i++) {
    if (i) await click(page, '阅读下一题')
    seen.add(await perform(page, published.items, i))
  }
  assert.equal(seen.size, 4)
  return metrics => {
    assert.equal(metrics.scheduledCount, 4)
    assert.equal(metrics.skippedCount, 1)
    assert.equal(metrics.controlledCount, 2)
    assert.equal(metrics.controlledCorrect, 1)
    assert.equal(metrics.controlFailedCount, 2)
    assert.equal(metrics.controlledAccuracy, .5)
  }
}
module.exports = { run, envelopes: 4 }
