'use strict'
const assert = require('node:assert/strict')

// Inspect rendered PCM on a silent parallel branch. The original destination and protocol are unmodified.
async function observeOutput(page) {
  await page.evaluate(() => {
    const state = { samples: [], rate: 0 }
    window.__hearingObservation = state
    const native = AudioNode.prototype.connect
    const taps = new WeakMap()
    AudioNode.prototype.connect = function (...args) {
      const result = native.apply(this, args)
      if (args[0] !== this.context.destination) return result
      const ctx = this.context
      let tap = taps.get(ctx)
      if (!tap) {
        tap = ctx.createScriptProcessor(512, 1, 1)
        const silent = ctx.createGain()
        silent.gain.value = 0
        native.call(tap, silent)
        native.call(silent, ctx.destination)
        tap.onaudioprocess = (event) => {
          state.rate = ctx.sampleRate
          if (state.samples.length < ctx.sampleRate * 9) {
            state.samples.push(...event.inputBuffer.getChannelData(0))
          }
        }
        taps.set(ctx, tap)
      }
      native.call(this, tap)
      return result
    }
  })
}
async function hearPair(page, button) {
  await page.evaluate(() => {
    window.__hearingObservation.samples.length = 0
  })
  await button.click()
  const handle = await page.waitForFunction(
    () => {
      const { samples, rate } = window.__hearingObservation
      const segments = []
      let first = null,
        last = null
      for (let i = 0; i < samples.length; i++) {
        if (Math.abs(samples[i]) < 0.01) continue
        if (last !== null && i - last > rate * 0.08) {
          segments.push([first, last])
          first = null
        }
        if (first === null) first = i
        last = i
      }
      if (last === null || samples.length - last < rate * 0.02) return false
      segments.push([first, last])
      if (segments.length !== 2 || segments.some(([a, b]) => b - a < 0.21 * rate)) return false
      const frequencies = segments.map(([a, b]) => {
        const crossings = []
        for (let i = a + Math.ceil(rate * 0.03); i < b - rate * 0.03; i++) {
          if (samples[i] <= 0 && samples[i + 1] > 0) {
            crossings.push(i - samples[i] / (samples[i + 1] - samples[i]))
          }
        }
        // UI-thread delivery can lose a render quantum under concurrent Chromium load.
        // A median of local periods estimates the physical waveform without assuming contiguous callbacks.
        const periods = crossings
          .slice(1)
          .map((sample, i) => sample - crossings[i])
          .filter((n) => n > 0)
          .sort((x, y) => x - y)
        return rate / periods[Math.floor(periods.length / 2)]
      })
      return {
        frequencies,
        lengths: segments.map(([a, b]) => (b - a) / rate),
        gap: (segments[1][0] - segments[0][1]) / rate,
      }
    },
    null,
    { timeout: 15000, polling: 90 },
  )
  const evidence = await handle.jsonValue()
  await handle.dispose()
  return evidence
}
async function runAudio(page, pitch) {
  await observeOutput(page)
  const b = (name) => page.getByRole('button', { name, exact: true })
  await b('检查设备').click()
  const calibration = b('播放试听')
  assert.equal(await calibration.isEnabled(), false)
  await page.getByRole('checkbox', { name: '我已戴好耳机，周围安静，音量舒适' }).check()
  const control = await hearPair(page, calibration)
  assert.ok(
    Math.abs(control.frequencies[0] - 480) < 2 && Math.abs(control.frequencies[1] - 640) < 2,
    'Measured calibration PCM: ' + JSON.stringify(control),
  )
  await b('两声都听清了，开始练习').click()
  const counts = { near: 0, short: 0, long: 0 }
  async function answer(formal) {
    const {
      frequencies: [a, bHz],
      lengths,
      gap,
    } = await hearPair(page, b('播放本题'))
    const duration = pitch ? 0.35 : 0.3
    assert.ok(
      lengths.every((x) => Math.abs(x - duration) < 0.04),
      'Unexpected tone durations: ' + JSON.stringify({ lengths, gap, a, bHz }),
    )
    if (pitch) {
      assert.ok(Math.abs(gap - 0.35) < 0.04 && Math.abs(a - bHz) > 6)
      await b(a > bHz ? '第一声更高' : '第二声更高').click()
    } else {
      const condition =
        Math.abs(gap - 0.25) < 0.04
          ? 'near'
          : Math.abs(gap - 1.5) < 0.04
            ? 'short'
            : Math.abs(gap - 4) < 0.04
              ? 'long'
              : null
      assert.ok(condition, 'Unexpected silence: ' + gap)
      if (formal) counts[condition]++
      await b(Math.abs(a - bHz) < 3 ? '音高相同' : '音高不同').click()
    }
  }
  for (let i = 0; i < 4; i++) {
    await answer(false)
    await b(i === 3 ? '开始正式测验' : '继续练习').click()
  }
  const total = pitch ? 12 : 24
  for (let i = 0; i < total; i++) {
    if (!pitch && i && i % 8 === 0) await b('开始下一组').click()
    await answer(true)
  }
  if (!pitch) assert.deepEqual(counts, { near: 8, short: 8, long: 8 })
  return (m) => {
    assert.equal(m.answeredTrials, total)
    assert.equal(m.interruptedTrials, 0)
    assert.equal(m.playbackFailures, 0)
    if (pitch) {
      for (const key of ['fine', 'middle', 'wide']) {
        assert.equal(m[key + 'Correct'], 4)
        assert.equal(m[key + 'Accuracy'], 1)
      }
    } else {
      assert.equal(m.baselineAccuracy, 1)
      for (const key of ['immediate', 'shortDelay', 'longDelay']) {
        assert.equal(m[key + 'Hits'], 4)
        assert.equal(m[key + 'HitRate'], 1)
        assert.equal(m[key + 'FalseAlarmRate'], 0)
      }
    }
  }
}
module.exports = { runAudio }
