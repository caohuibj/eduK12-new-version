'use strict'
const assert = require('node:assert/strict')
async function run(page) {
  const click = name => page.getByRole('button',{name,exact:true}).click()
  const card = page.locator('.prospective-card')
  const classify = async target => {
    await page.getByRole('heading',{name:'给卡片分类'}).waitFor()
    const [shape,badge]=(await card.getAttribute('aria-label')).split('，徽记')
    await click(badge===target?'特别键':shape)
  }
  await click('开始练习')
  await classify();await click('下一张练习')
  await classify();await click('开始正式分类')
  for(let i=0;i<8;i++) await classify()
  await page.getByRole('heading',{name:'记住稍后要做的事'}).waitFor()
  const target=(await page.getByText(/遇到「.+」徽记就选特别键/).textContent()).match(/遇到「(.+?)」/)[1]
  await click('练习新规则');await classify(target);await click('下一张练习')
  await classify(target);await click('开始单双数小游戏')
  for(const parity of ['双数','单数','双数','单数'])await click(parity)
  await click('回到卡片')
  for(let i=0;i<16;i++) await classify(target)
  await click(target);await click('特别键')
  return metrics=>{assert.equal(metrics.hits,4);assert.equal(metrics.targets,4);assert.equal(metrics.hitRate,1);assert.equal(metrics.falseAlarms,0);assert.equal(metrics.nontargets,12);assert.equal(metrics.remembered,1);assert.equal(metrics.fillerCorrect,4);assert.ok(metrics.retentionMs>=8000)}
}
module.exports={run,envelopes:25}
