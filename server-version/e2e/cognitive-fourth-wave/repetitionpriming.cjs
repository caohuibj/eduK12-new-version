'use strict'
const assert = require('node:assert/strict')
// Reference ink distributions manually associated with names after inspecting the original pictures.
// The driver classifies visible screenshots only. It never reads the stimulus IDs, SVG paths, seed or options to infer the target.
const reference = {
  "whole": {
    "台灯": "00000000000000003b7000000007f3d6000000270c5b500000a0094d200000fcf6990000002600d5000000005cf800000008c889f000000000000000",
    "风扇": "000288600000004879990000009083a7200000badfa4800000d8b83d2000004b16a900000003dd6000000000a7300000002fc8ff0000000000000000",
    "茶壶": "0000000000000000030000000000a76000002707dbfe23001be40000fe900a900000899001e00000dd20001b617b400000005c700000000000000000",
    "水瓶": "0000021000000000c78800000000c8e30000000290390000000b00057000000b88879000000900008000000c888890000008dffb5000000000000000",
    "上衣": "0000000000000006b8b8000001b37881a3000a1000000a005f15000508c008fc0009fd10000900080000000a000a0000000effff0000000000000000",
    "短裤": "00000000000000000000000000789999c00000bd9dd9f10000c90b70f60000c00900180000800d50080005c978d99a000288a1788400000000000000",
    "书包": "0000085000000000c9f20000000940094000000878869000000f2003b000004a8999900000db88be800000c799ac800000588888a000000000000000",
    "提篮": "00000000000000009fe600000004c45e2000000990099000078a9889996003e8dd8d8e000099ff8f9a000088ff9f98000008ab997000000000000000",
    "鱼": "0000000000000000000000000000e3000000003b9a951b7003ad05459460038105469630005999b51d10000011000000000000000000000000000000",
    "铅笔": "00000000000000000003e3000000007dff0000001ac6a9000004cb295000008c92a2000000e85900000004fe50000000000000000000000000000000"
  },
  "fragment": {
    "台灯": "00000000000000000640000000074063000000020808100000400206000000a5a1670000001300200000000007d0000000082370a000000000000000",
    "风扇": "00000660000000300571000000905240000000454a5140000033440b20000006115400000002a60000000000051000000009850a0000000000000000",
    "茶壶": "0000000000000000000000000000725000000306743a2200173400007710050000000670005000003110001b404a5000000023200000000000000000",
    "水瓶": "000001100000000072430000000086130000000090000000000000016000000035178000000600002000000935170000000334d70000000000000000",
    "上衣": "000000000000000078a6000000003330000000000000000056000005031008f30001cc100000000000000001000000000007bbb30000000000000000",
    "短裤": "000000000000000000000000002899000000002249356100002405309600001006001800005004500700057520c33100028300300000000000000000",
    "书包": "00000320000000008140000000094000400000036251900000002003b00000006507100000a144580000008740820000005300488000000000000000",
    "提篮": "0000000000000000861500000001940700000000000700000386006920000043da057e000005715601000054e73d1300000419417000000000000000",
    "鱼": "00000000000000000000000000005200000000390335000002a701258110000104000630000068600a10000011000000000000000000000000000000",
    "铅笔": "000000000000000000012000000000625f0000000a916800000007000000004242500000009349000000034300000000000000000000000000000000"
  }
}
async function visibleSignature(page, image) {
  await image.waitFor({ state: 'visible' })
  const png = await image.screenshot()
  return page.evaluate(async (uri) => {
    const input = new Image()
    input.src = uri
    await input.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 120; canvas.height = 100
    const context = canvas.getContext('2d')
    context.drawImage(input, 0, 0, 120, 100)
    const pixels = context.getImageData(0, 0, 120, 100).data
    const cells = new Array(120).fill(0)
    for (let y = 0; y < 100; y++) for (let x = 0; x < 120; x++) {
      cells[Math.floor(y / 10) * 12 + Math.floor(x / 10)] += 255 - pixels[(120*y+x)*4]
    }
    return cells.map(value => Math.min(15, Math.round(value / 550)).toString(16)).join('')
  }, 'data:image/png;base64,' + png.toString('base64'))
}
async function recognize(page, whole) {
 const image = page.getByRole('img',{name:whole?'完整物品线图':'不完整物品线图',exact:true})
 const observed = await visibleSignature(page,image)
 const candidates = Object.entries(reference[whole?'whole':'fragment']).map(([name,sig])=>({
  name, distance: Array.from(sig).reduce((sum,n,i)=>sum+Math.abs(parseInt(n,16)-parseInt(observed[i],16)),0)
 })).sort((a,b)=>a.distance-b.distance)
 assert.ok(candidates[0].distance < 80 && candidates[1].distance-candidates[0].distance > 55,
  'Visible picture must uniquely match the reviewed reference: '+JSON.stringify(candidates.slice(0,2)))
 return candidates[0].name
}
module.exports = { envelopes:12, async run(page) {
 const click = name => page.getByRole('button',{name,exact:true}).click()
 await click('开始练习')
 await click('显示整图')
 assert.equal(await recognize(page,true),'鱼')
 await click('通常用双手')
 assert.equal(await recognize(page,false),'铅笔')
 await click('铅笔'); await click('确认选择')
 await click('开始正式测验')
 const studied=new Set()
 for(let i=0;i<4;i++){
  await click('显示整图')
  studied.add(await recognize(page,true))
  await click('通常用双手')
 }
 assert.equal(studied.size,4)
 await click('左边');await click('右边')
 const probes = new Set()
 for(let i=0;i<8;i++){
  const name=await recognize(page,false)
  assert.ok(!probes.has(name));probes.add(name)
  // Prespecified synthetic behavior: recognize each studied object, report all unstudied ones as unrecognized.
  await click(studied.has(name)?name:'看过图，认不出')
  await click('确认选择')
 }
 return metrics=>{
  assert.equal(metrics.exposureCount,4);assert.equal(metrics.pairedCount,4)
  assert.equal(metrics.seenUsable,4);assert.equal(metrics.unseenUsable,4)
  assert.equal(metrics.seenCorrect,4);assert.equal(metrics.unseenCorrect,0)
  assert.equal(metrics.seenAccuracy,1);assert.equal(metrics.unseenAccuracy,0);assert.equal(metrics.primingDifference,100)
 }
}}
