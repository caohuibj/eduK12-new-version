'use strict'
const assert = require('node:assert/strict')
const published = require('../../frontend/src/modules/cognitive/tasks/causalcontrols/stories.json')
const { click, visibleStory, answerQuestion } = require('./reasoning-stimulus.cjs')
const answers = {"c01":[1,0],"c02":[2,2],"c03":[0,1],"c04":[1,1],"c05":[2,0],"c06":[0,2],"c07":[1,2],"c08":[2,1],"c09":[0,0],"c10":[1,0],"c11":[2,1],"c12":[0,2]}

async function perform(page, candidates, index) {
  const item = await visibleStory(page, candidates)
  const practice = item === published.practice
  const picks = practice ? [...published.practice.answers] : [...answers[item.id]]
  if (index === 0) picks[0] = (picks[0] + 1) % 3
  if (index === 1) picks[1] = null
  assert.equal(item.questions.length, 2)
  for (const [i, question] of item.questions.entries()) {
    assert.ok(question.evidence?.length > 0, 'Each experiment step must show its evidence')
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
    assert.equal(metrics.comparisonCorrect, 3)
    assert.equal(metrics.comparisonCount, 4)
    assert.equal(metrics.conclusionCorrect, 3)
    assert.equal(metrics.conclusionCount, 3)
  }
}
module.exports = { run, envelopes: 4 }
