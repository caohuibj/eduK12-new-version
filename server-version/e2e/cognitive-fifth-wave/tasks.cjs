'use strict'
const assert = require('node:assert/strict')
async function runArrows(page, awareness) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  async function answer(wrong, rating) {
    const target = await page.waitForFunction(
      () => {
        const panel = document.querySelector('[data-sequence-stage="target"] [data-stimulus="target"]')
        return panel && panel.getBoundingClientRect().height > 0 && panel.textContent.trim().split(/\s+/)[2]
      },
      undefined,
      { polling: 'raf', timeout: 6500 },
    )
    const right = (await target.jsonValue()) === '→'
    await target.dispose()
    await page.waitForTimeout(215)
    await page.keyboard.press(right !== wrong ? 'ArrowRight' : 'ArrowLeft')
    if (awareness) await click(rating)
    else
      await page.waitForFunction(() => !document.querySelector('[data-sequence-stage="target"]'), undefined, {
        polling: 'raf',
      })
  }
  if (awareness) await click('我觉得选错了')
  await click('开始练习')
  for (let i = 0; i < 4; i++) {
    await answer(false, '2 我觉得选对了')
    await click(i === 3 ? '开始正式测验' : '继续练习')
  }
  for (let i = 0; i < 32; i++) {
    const wrong = i % 4 === 2
    await answer(
      wrong,
      wrong
        ? i % 8 === 2
          ? '1 我觉得选错了'
          : '3 我还不能确定'
        : i % 8 === 0
          ? '1 我觉得选错了'
          : '2 我觉得选对了',
    )
  }
  return (m, trials) => {
    const rows = trials.map(({ payload }, i) => {
      const wrong = i % 4 === 2
      assert.equal(payload.choice, wrong ? 1 - payload.center : payload.center)
      assert.equal(payload.input, 'keyboard')
      if (awareness)
        assert.equal(
          payload.rating.choice,
          wrong ? (i % 8 === 2 ? 'error' : 'unsure') : i % 8 === 0 ? 'error' : 'correct',
        )
      const valid =
        !payload.interrupted &&
        !payload.premature &&
        payload.rtMs >= 150 &&
        Math.abs(payload.cueOnMs - 200) <= 100 &&
        Math.abs(payload.cueOffMs - payload.cueOnMs - 120) <= 100 &&
        Math.abs(payload.targetOffMs - payload.targetOnMs - payload.rtMs) <= 100
      return { payload, wrong, valid }
    })
    const valid = rows.filter((x) => x.valid)
    assert.ok(valid.length >= 28, 'At least 28 of 32 trials must meet display timing tolerances')
    assert.equal(m.answeredCount, valid.length)
    assert.equal(m.excludedCount, rows.length - valid.length)
    assert.equal(m.omittedCount, 0)
    assert.equal(m.errorCount, valid.filter((x) => x.wrong).length)
    if (awareness) {
      const rated = valid.filter(
        ({ payload: r }) => !r.rating.interrupted && r.rating.startMs - r.startMs - r.targetOffMs <= 250,
      )
      const errors = rated.filter((x) => x.wrong),
        correct = rated.filter((x) => !x.wrong)
      const hit = errors.filter((x) => x.payload.rating.choice === 'error').length
      const falseAlarm = correct.filter((x) => x.payload.rating.choice === 'error').length
      assert.ok(errors.length >= 4 && correct.length >= 4)
      assert.equal(m.ratedErrors, errors.length)
      assert.equal(m.ratedCorrect, correct.length)
      assert.equal(m.detectedErrors, hit)
      assert.equal(m.falseAlarms, falseAlarm)
      assert.equal(m.detectionRate, hit / errors.length)
      assert.equal(m.falseAlarmRate, falseAlarm / correct.length)
    } else {
      const eligible = rows.filter((row, i) => {
        const previous = rows[i - 1]
        if (!row.valid || !previous?.valid || !previous.wrong) return false
        const interval =
          row.payload.startMs +
          row.payload.targetOnMs -
          (previous.payload.startMs + previous.payload.targetOnMs + previous.payload.rtMs)
        return interval >= 220 && interval <= 650
      })
      assert.equal(m.eligiblePostErrors, eligible.length)
      assert.ok(m.accuracyPairs > 0 && m.accuracyPairs <= eligible.length)
      assert.ok(m.speedPairs <= eligible.length)
    }
  }
}
const { driver } = require('./block-browser.cjs')
module.exports = {
  recognitionconfidence: driver('recognitionconfidence'),
  delayedjudgment: driver('delayedjudgment'),
  selectiverestudy: driver('selectiverestudy'),
  revealedpreference: driver('revealedpreference'),
  effortdiscount: driver('effortdiscount'),
  dynamicworld: driver('dynamicworld'),
  picturesource: driver('picturesource'),
  posterroradjustment: { envelopes: 32, run: (page) => runArrows(page, false) },
  errorawareness: { envelopes: 32, run: (page) => runArrows(page, true) },
}
