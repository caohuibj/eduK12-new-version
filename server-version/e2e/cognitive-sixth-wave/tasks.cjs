'use strict'
const assert = require('node:assert/strict')
const click = (page, name) => page.getByRole('button', { name, exact: true }).click({ timeout: 90000 })
async function playStory(page, choices, practice) {
  await click(page, '播放故事')
  for (const choice of choices) {
    await click(page, '播放问题和选项')
    await click(page, '选项' + choice)
    if (practice) await click(page, '继续练习')
  }
}
async function runStory(page) {
  await click(page, '开始练习')
  await page.locator('audio').evaluate((audio) => audio.play())
  await click(page, '听清了，进入练习')
  await playStory(page, ['一', '二', '三'], true)
  await click(page, '准备正式测验')
  await click(page, '开始正式测验')
  for (let i = 0; i < 2; i++) {
    if (i) await click(page, '开始第二篇')
    await playStory(page, ['一', '一', '一'], false)
    await click(page, '保存本篇')
  }
  return (m, trials) => {
    assert.equal(m.validStories, 2)
    assert.equal(m.excludedStories, 0)
    assert.equal(m.factCorrect + m.goalCorrect + m.causeCorrect, 2)
    for (const kind of ['fact', 'goal', 'cause']) {
      assert.equal(m[kind + 'Presented'], 2)
      assert.equal(m[kind + 'Omitted'], 0)
    }
    assert.ok(trials.every((row) => row.payload.finishedClips.length === 4))
  }
}
async function shelf(page, n, practice) {
  for (let i = 0; i < n; i++) {
    const board = page.locator('.reference-shelf')
    const title = await page.locator('[data-activity-step="shelf' + i + '"] h2').innerText(),
      name = title.slice(-2)
    const labels = await board
      .locator('button')
      .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')))
    const matches = labels.filter(
      (x) => x.endsWith('｜' + name) && (practice || !title.includes('同伴') ? x.includes('｜通格｜') : true),
    )
    const size = (x) => Number(x.split('｜')[2])
    matches.sort((a, b) => (size(a) - size(b)) * (title.includes('最大') ? -1 : 1))
    await board.getByRole('button', { name: matches[0], exact: true }).click()
    if (practice) await click(page, '继续练习')
  }
}
async function runShelf(page) {
  await click(page, '开始练习')
  await shelf(page, 2, true)
  await click(page, '查看练习结果')
  await click(page, '开始正式测验')
  await shelf(page, 8, false)
  await click(page, '保存本组')
  return (m) => {
    assert.equal(m.speakerIntrusionRate, 1)
    assert.equal(m.ruleIntrusionRate, 0)
    assert.equal(m.speakerBaselineCorrect, 2)
    assert.equal(m.validBlocks, 1)
  }
}
async function runFace(page) {
  await click(page, '开始练习')
  for (const answer of ['同一个人', '不同的人']) {
    await click(page, answer)
    await click(page, '继续练习')
  }
  await click(page, '查看练习结果')
  await click(page, '开始正式测验')
  for (let i = 0; i < 8; i++) {
    const urls = await page
      .locator('[data-activity-step="pair' + i + '"] .face-identity-pair img')
      .evaluateAll((images) =>
        images.map((im) => ({ ready: im.complete && im.naturalWidth > 0, src: im.currentSrc })),
      )
    assert.ok(urls.length === 2 && urls.every((x) => x.ready))
    await click(page, '同一个人')
  }
  await click(page, '保存本组')
  return (m) => {
    assert.equal(m.sameHits, 4)
    assert.equal(m.falseMatches, 4)
    assert.equal(m.validBlocks, 1)
  }
}
async function runEmotion(page) {
  await click(page, '开始练习')
  for (let i = 0; i < 4; i++) {
    await click(page, '播放语音')
    await click(page, '继续练习')
    await click(page, '平静')
    await click(page, '看下一段')
  }
  await click(page, '查看练习结果')
  await click(page, '开始正式测验')
  for (let i = 0; i < 8; i++) {
    await click(page, '播放语音')
    await click(page, '平静')
  }
  await click(page, '保存本组')
  return (m) => {
    assert.equal(m.validBlocks, 1)
    assert.equal(m.calmRate, 1)
    assert.equal(m.angerRate, 0)
    assert.equal(m.unheard, 0)
    assert.equal(m.skipped, 0)
  }
}

module.exports = {
  faceidentity: { run: runFace, envelopes: 1 },
  voiceemotion: { run: runEmotion, envelopes: 1, timeoutMs: 320000 },
  mandarinstory: { run: runStory, envelopes: 2, timeoutMs: 480000 },
  referentialcommunication: { run: runShelf, envelopes: 1 },
}
