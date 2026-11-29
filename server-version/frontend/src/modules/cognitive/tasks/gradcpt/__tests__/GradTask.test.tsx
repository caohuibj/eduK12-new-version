import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CognitiveTaskStartContext } from '../../shared/CognitiveTaskPresentation'
import { configFor, compact, expand } from '../protocol'
import { reviewGrad } from '../analysis'
import { gradConfig, gradPlan, gradPracticePlans } from '../classic'
import { GradCapture } from '../capture'
import { GradTask } from '../GradTask'
import { GRAD_ASSETS } from '../assets'
import { score } from '../../../../../../../backend/src/modules/cognitive/tasks/gradcpt/scorer'
vi.mock('../asset-loader', () => ({
  loadGradAssets: async () => ({
    urls: Object.fromEntries(GRAD_ASSETS.map((a) => [a.file, '/fixture/' + a.file])),
    release: () => {},
  }),
}))
let at = 100,
  raf: FrameRequestCallback | undefined
beforeEach(() => {
  at = 100
  vi.spyOn(performance, 'now').mockImplementation(() => at)
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
    raf = f
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {
    raf = undefined
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function frame(delta = 0) {
  at += delta
  const f = raf
  raf = undefined
  act(() => f?.(at))
}
function tap(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}
const seed = 'real-dom-grad',
  config = configFor('experience')
function start() {
  const save = vi.fn().mockResolvedValue(true),
    done = vi.fn().mockResolvedValue(undefined),
    host = vi.fn()
  render(
    <CognitiveTaskStartContext.Provider value={{ onInitialAction: host }}>
      <GradTask
        taskContext={{
          config,
          randomSeed: seed,
          configVersion: '1.0.0',
          engineVersion: '1.0.0',
          scoringVersion: '1.0.0',
          sessionId: 'grad-test',
          attemptNo: 1,
          testType: 'gradcpt',
        }}
        trialIndex={0}
        onTrialComplete={save}
        onTaskComplete={done}
      />
    </CognitiveTaskStartContext.Provider>,
  )
  return { save, done, host }
}
describe('渐变城市与山景', () => {
  it('keeps the verified material counts, image bags and seeded experience sequence distinct from the fixed 300-image research series', () => {
    for (const p of ['experience', 'research'] as const) {
      const images = gradPlan(gradConfig(p), seed)
      expect(images.filter((x) => x.kind === 'city')).toHaveLength(p === 'experience' ? 90 : 268)
      expect(images.filter((x) => x.kind === 'mountain')).toHaveLength(p === 'experience' ? 10 : 32)
      expect(images.filter((x) => x.kind === 'boundary')).toHaveLength(2)
    }
    expect(gradPlan(gradConfig('research'), 'another')).toEqual(gradPlan(gradConfig('research'), seed))
    expect(gradPlan(gradConfig('experience'), 'another')).not.toEqual(
      gradPlan(gradConfig('experience'), seed),
    )
  })
  it('displays overlapping fading layers, rehearses eight rules without saving and preserves an interrupted formal segment without counting unseen cities as misses', async () => {
    const { host, save, done } = start()
    await screen.findByRole('button', { name: '开始练习' })
    tap('开始练习')
    expect(host).toHaveBeenCalledOnce()
    const practice = gradPracticePlans(gradConfig('experience'), seed, 0)
    for (const [i, plan] of practice.entries()) {
      frame()
      for (const [j, slot] of plan.entries()) {
        for (let n = 1; n <= 8; n++) {
          frame(slot.durationMs / 8)
          if (j === 1 && n === 4) {
            const [from, to] = Array.from(document.querySelectorAll<HTMLImageElement>('.grad-pictures img'))
            expect(from.src).not.toBe(to.src)
            expect(Number(to.style.opacity)).toBe(0.5)
          }
          if (j === 1 && n === 7 && slot.kind === 'city') {
            fireEvent.keyDown(window, { code: 'Space' })
            fireEvent.keyUp(window, { code: 'Space' })
          }
        }
      }
      expect(screen.getByText(/这张做对了/)).toBeTruthy()
      tap(i === 7 ? '查看练习结果' : '下一张练习')
    }
    expect(save).not.toHaveBeenCalled()
    tap('开始连续看片')
    frame()
    frame(100)
    fireEvent.blur(window)
    await screen.findByText('正式呈现提前结束，已有记录已保存。')
    expect(done).toHaveBeenCalledOnce()
    const payload = save.mock.calls[0][0],
      res = score({ config, randomSeed: seed, trials: [{ trialIndex: 0, payload }] })
    expect(res.metrics).toMatchObject({
      missingCount: 100,
      omissionCount: 0,
      falseAlarmCount: 0,
      medianRtMs: null,
    })
    expect(res.qualityFlags.interrupted).toBe(true)
  })
  it('replays real capture of a key immediately before or after a simultaneous rAF, while rejecting an unobserved opacity', () => {
    // In the slower practice fade, 0.7 ms / 1600 ms is exactly a half-step at six
    // opacity decimals. Use the same integer-clock computation for capture and replay.
    const classic = gradConfig('experience'),
      slow = gradPracticePlans(classic, seed, 0)[0]
    const practice = new GradCapture(classic, slow, 1000.1)
    practice.tick(1000.8)
    practice.event(1000.8, 'down', 'key:Space', 'keyboard')
    practice.interrupt('window_blur', 1020.1)
    expect(practice.raw.frames[1].opacity).toBe(0.000438)
    expect(expand(compact(practice.raw), slow).frames).toEqual(practice.raw.frames)
    expect(() => reviewGrad(practice.raw, slow)).not.toThrow()
    for (const beforePaint of [true, false]) {
      const c = gradConfig('experience'),
        cap = new GradCapture(c, gradPlan(c, seed), 0)
      cap.tick(16.7)
      if (beforePaint) cap.event(33.3, 'down', 'key:Space', 'keyboard')
      cap.tick(33.3)
      if (!beforePaint) cap.event(33.3, 'down', 'key:Space', 'keyboard')
      cap.interrupt('window_blur', 34)
      const b = compact(cap.raw)
      const run = () => score({ config, randomSeed: seed, trials: [{ trialIndex: 0, payload: b }] })
      expect(() => run()).not.toThrow()
      b.events[0].opacity = 0.5
      expect(() => run()).toThrow()
    }
  })
  it('excludes catastrophic gaps and leaves within-person variability undefined when there are too few correctly attributed hits', () => {
    const plan = gradPlan(gradConfig('experience'), seed),
      cap = new GradCapture(gradConfig('experience'), plan, 1000)
    cap.tick(2000)
    cap.interrupt('paint_stall', 2000)
    const r = score({ config, randomSeed: seed, trials: [{ trialIndex: 0, payload: compact(cap.raw) }] })
    expect(r.qualityFlags.paintStall).toBe(true)
    expect(r.metrics.rtSdMs).toBeNull()
    expect(r.metrics.goCount).toBe(0)
  })
})
