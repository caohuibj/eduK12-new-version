import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CognitiveTaskStartContext } from '../../shared/CognitiveTaskPresentation'
import { MotTask } from '../MotTask'
import { configFor, planFor, position, type Trial } from '../protocol'
import { planFor as backendPlan } from '../../../../../../../backend/src/modules/cognitive/tasks/mot/protocol'
import { score } from '../../../../../../../backend/src/modules/cognitive/tasks/mot/scorer'
const seed = 'mot-real-dom',
  config = configFor('experience')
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
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    arc: vi.fn(),
    beginPath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function tap(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}
function frame(n: number) {
  at += n
  const f = raf
  raf = undefined
  act(() => f?.(at))
}
function start() {
  const save = vi.fn().mockResolvedValue(true),
    done = vi.fn().mockResolvedValue(undefined),
    host = vi.fn()
  render(
    <CognitiveTaskStartContext.Provider value={{ onInitialAction: host }}>
      <MotTask
        taskContext={{
          config,
          randomSeed: seed,
          testType: 'mot',
          configVersion: '2.0.0',
          engineVersion: '2.0.0',
          scoringVersion: '2.0.0',
          attemptNo: 1,
          sessionId: 'mot-test',
        }}
        trialIndex={0}
        onTrialComplete={save}
        onTaskComplete={done}
      />
    </CognitiveTaskStartContext.Provider>,
  )
  tap('设置观看距离')
  fireEvent.change(screen.getByLabelText('眼睛到屏幕的距离（厘米）'), { target: { value: '40' } })
  fireEvent.click(screen.getByRole('checkbox'))
  tap('确认校准')
  return { save, done, host }
}
function finish(index: number, practice: boolean) {
  const p = planFor(config, seed, index, practice)
  tap('开始本轮追踪')
  expect(screen.getByRole('img', { name: '提示目标小球' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: '球 1' })).toBeNull()
  frame(1000)
  expect(screen.getByRole('img', { name: '无标记的移动小球' })).toBeTruthy()
  for (let i = 0; i < 200; i++) frame(40)
  expect(screen.getByRole('img', { name: '画面遮盖' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: '球 1' })).toBeNull()
  frame(500)
  for (const id of p.targetIds) tap('球 ' + (p.labels[id] + 1))
  tap('确认所选小球')
}
describe('动态多目标追踪', () => {
  it('uses the same replay on both sides and balances loads while keeping every final selectable position separate', () => {
    for (const profile of ['experience', 'standard', 'research'] as const) {
      const c = configFor(profile)
      const plans = Array.from({ length: c.totalTrials }, (_, i) => planFor(c, seed, i))
      for (const k of [2, 3, 5]) expect(plans.filter((p) => p.load === k)).toHaveLength(c.totalTrials / 3)
      for (const [i, p] of plans.entries()) {
        expect(p).toEqual(backendPlan(c, seed, i))
        expect(p.targetIds).toHaveLength(p.load)
        const points = p.objects.map((o) => position(o, c.motionMs))
        expect(
          points.every((pt, a) =>
            points.slice(a + 1).every((q) => Math.hypot(q.x - pt.x, q.y - pt.y) >= 1.5),
          ),
        ).toBe(true)
      }
    }
  })
  it('shows cue, identical moving objects, an unselectable mask and a withheld probe; excludes practice and retains the interrupted opportunity separately', async () => {
    const { save, done, host } = start()
    expect(host).toHaveBeenCalledOnce()
    finish(0, true)
    tap('下一轮练习')
    finish(1, true)
    tap('准备正式追踪')
    expect(save).not.toHaveBeenCalled()
    finish(0, false)
    await screen.findByRole('button', { name: '开始本轮追踪' })
    tap('开始本轮追踪')
    frame(1000)
    frame(40)
    fireEvent.blur(window)
    await screen.findByText('本次追踪记录已保存。')
    expect(done).toHaveBeenCalledOnce()
    const trials = save.mock.calls.map(([payload], trialIndex) => ({ payload: payload as Trial, trialIndex }))
    const r = score({ config, randomSeed: seed, trials })
    expect(r.metrics).toMatchObject({ trackedRate: 1, validTrials: 1, excludedTrials: 1, unseenTrials: 7 })
    expect(r.qualityFlags.interrupted).toBe(true)
  })
})
