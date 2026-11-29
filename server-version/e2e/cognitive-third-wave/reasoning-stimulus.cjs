'use strict'
const assert = require('node:assert/strict')
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()

async function visibleStory(page, candidates) {
  const panel = page.locator('section.reasoning-story')
  const paragraph = panel.locator('p').nth(1)
  await paragraph.waitFor({ state: 'visible' })
  const text = (await paragraph.innerText()).trim()
  assert.ok(text.length >= 12, 'Participant must see a complete story')
  const matches = candidates.filter(item => item.story === text)
  assert.equal(matches.length, 1, 'Visible story must identify one frozen stimulus')
  assert.equal(await panel.getAttribute('data-reasoning-item'), matches[0].id)
  return matches[0]
}

async function answerQuestion(page, question, selected) {
  const panel = page.locator('.reasoning-story')
  assert.ok(question.text.length >= 6)
  await panel.getByRole('heading', { name: question.text, exact: true }).waitFor({ state: 'visible' })
  const evidence = question.evidence ?? []
  const rows = panel.getByRole('listitem')
  assert.equal(await rows.count(), evidence.length)
  for (const [i, line] of evidence.entries()) {
    assert.ok(line.trim().length > 0)
    assert.ok(await rows.nth(i).isVisible())
    assert.equal((await rows.nth(i).innerText()).trim(), line)
  }
  const group = panel.getByRole('group', { name: '备选答案' })
  const options = group.getByRole('button')
  assert.equal(await options.count(), question.options.length)
  assert.ok(question.options.length >= 2 && new Set(question.options).size === question.options.length)
  for (const [i, label] of question.options.entries()) {
    assert.ok(label.trim().length > 0)
    assert.ok(await options.nth(i).isVisible())
    assert.equal((await options.nth(i).innerText()).trim(), label)
  }
  if (selected === null) return click(page, '跳过本问')
  await group.getByRole('button', { name: question.options[selected], exact: true }).click()
  await click(page, '确认本问')
}
module.exports = { click, visibleStory, answerQuestion }
