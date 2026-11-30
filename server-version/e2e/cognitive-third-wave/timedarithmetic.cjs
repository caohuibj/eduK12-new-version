'use strict'
const assert=require('node:assert/strict')
exports.envelopes=1
exports.run=async function run(page) {
  const button=name=>page.getByRole('button',{name,exact:true}).click()
  const field=page.getByRole('textbox',{name:'输入整数答案'})
  const visible=page.locator('[data-arithmetic-expression]')
  async function submit(offset=0) {
    const match=(await visible.innerText()).match(/(\d+)\s*([+−×÷])\s*(\d+)/)
    assert.ok(match,'visible arithmetic expression')
    const a=Number(match[1]),b=Number(match[3])
    const value={'+':a+b,'−':a-b,'×':a*b,'÷':a/b}[match[2]]+offset
    await field.fill(String(value)); await button('确认答案')
  }
  await button('开始练习')
  for(let i=0;i<2;i++) { await submit();await button('下一道练习') }
  await button('跳过本题');await button('准备正式作答');await button('开始正式计时')
  await button('确认答案')
  await page.getByRole('alert').filter({hasText:'请输入一至三位'}).waitFor()
  for(let i=0;i<4;i++) await submit()
  await submit(1);await button('跳过本题')
  await visible.waitFor({state:'hidden',timeout:75000})
  return metrics=>{
    assert.equal(metrics.effectiveSeconds,60);assert.equal(metrics.correctPerMinute,4)
    assert.equal(metrics.correctCount,4);assert.equal(metrics.answeredCount,5);assert.equal(metrics.accuracy,.8)
    assert.equal(metrics.errorCount,1);assert.equal(metrics.invalidInputCount,1);assert.equal(metrics.skippedCount,1)
    assert.equal(metrics.unfinishedCount,1);assert.equal(metrics.unreachedCount,89)
  }
}
