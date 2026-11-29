'use strict'
const assert = require('node:assert/strict')
// Hand-labelled 24×24 silhouettes of the final, visible designs. The driver sees the painted
// screenshot only and never reads an SVG path, its hidden geometry, a name key, or the session seed.
const references = {
  冰淇淋: 'AAAAAAAAAAAAABgAAGYAAYGAAQCAAQBAAgAgBAAgBAAgBxHgAe7AAQMAAMUAAPoAAHoAAGwAADwAADgAABgAAAAAAAAAAAAA',
  气球: 'AAAAAAAAADwAAMMAASCAAkDAAoBAAgBAAgBAAgBAAgBAAQDAAQCAAIEAAGYAABwAABgAAAgAAAQAAAgAABgAAAgAAAgAAAAA',
  雨伞: 'AAAAAAAAAAAAABAAAD4AAe+AAkJABIEgCQEQEQCIEgCIOkPcN/zkABAAABAAABAAABAAABAAABAAAJAAAGAAAAAAAAAAAAAA',
  钥匙: 'AAAAAAAAAAAAAAAAD8AAGCAAFxAAKRAAJxAAIBgAEBwAGP8ABxeAADFAABbwAAloAAJwAAOwAAAAAAAAAAAAAAAAAAAAAAAA',
  自行车: 'AAAAAAAAAAAAAAAAAAAAAAAAAAHAAcCAAICAAP+AAMJAAcxAHzB4M2DkY5EiR5kiR/kCQJ0CYIECMwDMDgAwAAAAAAAAAAAA',
  杯子: 'AAAAAAAAAAAAAAAAAAAAAAAAB/8ACACAD/+ACAD4CADsCACUCACUCADoCACYCADgCAEABAMAA/wAAAAAAAAAAAAAAAAAAAAA',
  剪刀: 'AAAAAAAAAAAAAABAAwDAAwHAA4NAAYaAAUSAAUkAAVIAAKYAAOQAAOgAAbAAH3AAIXAAIdgAIYgAMwgADJAAAGAAAAAAAAAA',
  袜子: 'AAAAAAAAAAAAADwAAD/AAD+AACeAACCAAECAAEEAAEEAAGEAAJEAAwoADAoAHAoAIgQAIjgAIuAAHwAAAAAAAAAAAAAAAAAA',
  铅笔: 'AAAAAAAAAAAAAADgAAGQAAPIAAXoAArwABWgACtAAFaAAK0AAVoAArQABWgADtAADaAAC0AAHYAAHwAAAAAAAAAAAAAAAAAA',
  梳子: 'AAAAAAAAAAAAAAAAAAAAAAAAB//gH//4H//0EAAUF6vUH6/UH//0H//8H//8H//8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  锤子: 'AAAAAAAAAAAAAAAAAAwAHHPAP4BgIQDwIQP4P4QMHHwAAEgAAGgAAGgAAGgAAGgAAGgAAGgAAGgAAEgAAHgAAAAAAAAAAAAA',
  勺子: 'AAAAAAAAAHgAAGQAAMIAAMIAAMIAAIIAAMIAAOQAAEQAAGgAACgAACgAACgAACgAACgAACQAACQAADQAABQAABgAAAAAAAAA',
  鱼: 'AAAAAAAAAAAAAAAAAAAAAAAAABgAADgAAfwEAoMcBED4DlxIGFYICFhkBsGcAcYMAHwAAAgAAAAAAAAAAAAAAAAAAAAAAAAA',
  胡萝卜: 'AAAAAAAAAAMgAANgAAK4AAL8AB/YACHgAGCAAGCAAJCAAI2AAYMAAwYAAogABnAABGAABYAADgAACAAAAAAAAAAAAAAAAAAA',
  闹钟: 'AAAAAAAAAAAADwHwGYGIFhhoHH44A73AA8PABxjgBRigBhhgBhhgBgxgBgJgBgBgBQCgAoFAAX6AAeeAA73AAAAAAAAAAAAA',
  吉他: 'AAAAAAAIAAAcAAA8AAA4AABwAADgAAHAAB/AABOAACMAB8YACD4AEFwAEHwAEHQAEeQACMQADAQABhgAAfAAAAAAAAAAAAAA',
  帆船: 'AAAAAAAAAAAAAA8AAB8AADwAAD4AAH0AALyAATzAAzxAAjwgBDwQCD/wD//wP//8EAAICf+QBAAwA//gAAAAAAAAAAAAAAAA',
  茶壶: 'AAAAAAAAAAAAAAAAADwAACQAADwAAH4YcMNsLef8MxhMGABcBAB8AgBwAgBgAgBAAQCAAYEAAH4AAAAAAAAAAAAAAAAAAAAA',
  台灯: 'AAAAAAAAAAAAAAAAAP8AAQEAAQGAAgCAAgCABPxABP5AB//AAHwAAA8AAAOAAAOAAA4AABwAADgAA/+AB//AAAAAAAAAAAAA',
  书包: 'AAAAADgAAF4AAH4AAP8AAwCABgBABAAgBH8gD4DgDAAwFAA4Ff+oFwCYG//YGgJQCgBQC//QCAAQDAAQB//gAAAAAAAAAAAA',
}
async function readCompletePicture(page) {
  const graphic = page.getByRole('img', { name: '完整的物体线图', exact: true })
  const png = (await graphic.screenshot()).toString('base64')
  const raster = await page.evaluate(async (data) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 24
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 24, 24)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, 24, 24)
    const rgba = ctx.getImageData(0, 0, 24, 24).data
    return Array.from(
      { length: 576 },
      (_, i) => 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2] < 205,
    )
  }, png)
  const scores = Object.entries(references)
    .map(([name, ref]) => {
      const bits = Buffer.from(ref, 'base64')
      let union = 0,
        intersection = 0
      raster.forEach((ink, i) => {
        const reference = (bits[i >> 3] & (128 >> i % 8)) !== 0
        if (ink || reference) union++
        if (ink && reference) intersection++
      })
      return { name, similarity: intersection / union }
    })
    .sort((a, b) => b.similarity - a.similarity)
  assert.ok(
    scores[0].similarity > 0.48 && scores[0].similarity - scores[1].similarity > 0.12,
    'Unrecognizable complete picture: ' + JSON.stringify(scores.slice(0, 2)),
  )
  return scores[0].name
}
async function named(page, fragment) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  if (fragment)
    for (let i = 1; i < 4; i++) {
      await page
        .getByRole('img', { name: '不完整的物体线图，第' + i + '级', exact: true })
        .waitFor({ state: 'visible' })
      await click('再看一些')
    }
  const name = await readCompletePicture(page)
  await page.getByRole('textbox', { name: '物体名称' }).fill(name)
  await click('提交名称')
}
module.exports = {
  envelopes: 6,
  async run(page) {
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    await click('开始练习')
    await click('我自己输入')
    await named(page, true)
    await click('继续练习')
    await named(page, false)
    await click('开始正式测验')
    for (let i = 0; i < 4; i++) await named(page, true)
    await click('开始整图命名')
    for (let i = 0; i < 2; i++) await named(page, false)
    return (metrics) => {
      assert.equal(metrics.validCount, 6)
      assert.equal(metrics.recognizedCount, 4)
      assert.equal(metrics.firstAt4, 4)
      assert.equal(metrics.unrecognizedCount, 0)
      assert.equal(metrics.medianFirstLevel, 4)
      assert.equal(metrics.wholeCorrect, 2)
      assert.equal(metrics.wholeAccuracy, 1)
    }
  },
}
