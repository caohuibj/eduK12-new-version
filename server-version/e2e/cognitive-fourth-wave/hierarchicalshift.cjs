'use strict'
const assert = require('node:assert/strict')

async function run(page) {
  const click = name => page.getByRole('button', { name, exact: true }).click()
  async function answer() {
    // These live stages can be shorter than a locator's retry interval. Observe the painted cue on the page clock.
    const cue = await page.waitForFunction(() => {
      const el = document.querySelector('[data-sequence-stage="cue"] [data-stimulus="cue"]')
      return el && el.getBoundingClientRect().height > 0 && el.textContent.trim()
    }, undefined, {polling:'raf',timeout:6500})
    const whole = (await cue.jsonValue()) === '看整体'
    const answer = await page.waitForFunction(global => {
      const svg = document.querySelector('[data-sequence-stage="target"] [data-stimulus="target"] svg')
      if (!svg || !svg.getBoundingClientRect().height) return false
      const nodes = [...svg.querySelectorAll('g > *')]
      if (nodes.length !== 16) throw Error('Expected sixteen visible local shapes')
      const radii = nodes.map(el => {
        const box = el.getBBox()
        return Math.round(Math.hypot(box.x + box.width / 2 - 80, box.y + box.height / 2 - 80))
      })
      return (global ? new Set(radii).size === 1 : nodes[0].tagName === 'circle') ? 'ArrowLeft' : 'ArrowRight'
    },whole,{polling:'raf',timeout:6500})
    await page.waitForTimeout(220)
    await page.keyboard.press(await answer.jsonValue())
  }
  await click('开始练习')
  for (let i=0;i<4;i++){await answer();await click(i===3?'开始正式测验':'继续练习')}
  for (let i=0;i<17;i++)await answer()
  return metrics => {
    for (const condition of ['globalRepeat','globalSwitch','localRepeat','localSwitch']){
      assert.ok(metrics[condition+'Valid']>=2);assert.equal(metrics[condition+'Accuracy'],1)
    }
  }
}
module.exports={run,envelopes:17}
