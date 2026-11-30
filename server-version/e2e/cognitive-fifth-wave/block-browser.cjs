'use strict'
const assert = require('node:assert/strict')
const { participant } = require('./block-participant.cjs')
function driver(task) {
  return {
    envelopes: 1,
    timeoutMs: 360000,
    async run(page) {
      const click = (name) => page.getByRole('button', { name, exact: true }).click()
      await click('开始练习')
      let decide = participant(task),
        previous = '',
        formal = false
      for (let n = 0; n < 240; n++) {
        const snapshot = await page.waitForFunction(
          (previous) => {
            const q = document.querySelector('section.block-task')
            if (q) {
              const title = q.querySelector('h2')?.textContent,
                text = q.querySelector('.block-task__stimulus')?.textContent ?? '',
                id = q.dataset.activityStep
              const key = id + '|' + title + '|' + text
              if (key === previous) return false
              return {
                key,
                title,
                text,
                picture: q.querySelector('svg path')?.getAttribute('d') ?? '',
                options: [...q.querySelectorAll('.block-task__options button')].map((e) => e.textContent),
                entry: !!q.querySelector('input'),
              }
            }
            const actions = ['继续练习', '查看练习结果', '开始正式测验', '保存本组', '重试保存', '重新练习']
            const button = [...document.querySelectorAll('button')].find((b) =>
              actions.includes(b.textContent.trim()),
            )
            if (!button || button.disabled || button.textContent === previous) return false
            return { key: button.textContent, button: button.textContent }
          },
          previous,
          { polling: 'raf', timeout: 23000 },
        )
        const view = await snapshot.jsonValue()
        await snapshot.dispose()
        previous = view.key
        if (view.button) {
          assert.notEqual(view.button, '重新练习', 'practice comprehension failed')
          if (view.button === '开始正式测验') {
            formal = true
            decide = participant(task)
            previous = ''
          }
          await click(view.button)
          if (view.button === '保存本组') {
            assert.ok(formal)
            break
          }
          continue
        }
        const answer = decide(view)
        if (view.entry) {
          if (answer) {
            await page.getByLabel('配对词', { exact: true }).fill(answer)
            await click('提交配对词')
          } else await click('想不起来')
        } else if (answer !== null) await click(answer)
      }
      return (metrics) => {
        assert.equal(metrics.validBlocks, 1)
        assert.equal(metrics.excludedBlocks, 0)
        const wanted = {
          recognitionconfidence: { type2Auc: 1, correctRated: 8, errorRated: 4 },
          delayedjudgment: { recallRate: 0.5, predictionAuc: 1, recalled: 3 },
          selectiverestudy: {
            picks: 3,
            weakPicks: 3,
            repeatedPicks: 2,
            gainDifference: 0,
            selfFinal: 4,
            fixedFinal: 4,
          },
          revealedpreference: { garpViolations: 0, repeatConsistency: 1, purchases: 8 },
          effortdiscount: {
            choiceRate2: 0,
            choiceRate4: 1,
            choiceRate6: 1,
            completedOffers: 6,
            earnedPoints: 24,
          },
          dynamicworld: { relationAccuracy: 1, goalRate: 1, meanDistance: 0 },
          picturesource: { sourceAccuracy: 1, hits: 4, falseAlarms: 0 },
        }
        for (const [key, value] of Object.entries(wanted[task])) assert.equal(metrics[key], value, key)
      }
    },
  }
}
module.exports = { driver }
