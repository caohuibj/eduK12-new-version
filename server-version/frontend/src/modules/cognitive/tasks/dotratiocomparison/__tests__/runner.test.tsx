import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { DotRatioTask } from '../DotRatioTask'
import { DotTrial } from '../DotTrial'
import { dotConfig, dotPlan, practicePlan } from '../protocol'
import { dotPlan as servicePlan } from '../../../../../../../backend/src/modules/cognitive/tasks/dotratiocomparison/protocol'
const seed = 'class4-handkey',
  ctx = {
    sessionId: 's',
    testType: 'dotratiocomparison',
    engineVersion: '1.0.0',
    scoringVersion: '1.0.0',
    configVersion: '1.0.0',
    attemptNo: 1,
    randomSeed: seed,
    config: { ...dotConfig, totalTrials: 24 },
  }
const start = 1790000000000,
  click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const tick = (n: number) =>
  act(() => {
    vi.advanceTimersByTime(n)
  })
const press = (side: 'left' | 'right') => fireEvent.keyDown(window, { key: side === 'left' ? 'f' : 'j' })
beforeEach(() => {
  vi.useFakeTimers({ now: start, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now() - start)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) =>
    window.setTimeout(() => cb(performance.now()), 16),
  )
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => window.clearTimeout(id))
  vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: SVGElement) {
    const left = this.dataset.arraySide === 'left' ? 20 : 164
    return {
      width: 128,
      height: 128,
      top: 60,
      bottom: 188,
      left,
      right: left + 128,
      x: left,
      y: 60,
      toJSON() {
        return {}
      },
    }
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
describe('双点阵呈现和回答', () => {
  it('changes training answer order while keeping two left and two right per attempt', () => {
    for (const seed of ['class', 'school', 'a', 'b']) {
      const patterns = [0, 1, 2].map((round) => practicePlan(seed, round).map((s) => s.moreSide))
      for (const pattern of patterns) expect(pattern.filter((x) => x === 'left')).toHaveLength(2)
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < i; j++)
          expect(patterns[i].filter((x, k) => x === patterns[j][k]).length).toBeLessThan(3)
    }
  })
  it('renders the complete server-reconstructible dot coordinates, sizes and order', () => {
    for (const size of [24, 48, 72]) expect(dotPlan('parity', size)).toEqual(servicePlan('parity', size))
  })

  it('drives the complete practice, timed display, pauses, saved retry and final', async () => {
    const records: Record<string, unknown>[] = [],
      final = vi.fn(async () => {})
    let retry = true
    function Host() {
      const [i, next] = useState(0)
      return (
        <DotRatioTask
          taskContext={ctx}
          trialIndex={i}
          onTaskComplete={final}
          onTrialComplete={async (r) => {
            records.push(r)
            if (retry) {
              retry = false
              return false
            }
            next((n) => n + 1)
            return true
          }}
        />
      )
    }
    render(<Host />)
    click('开始练习')
    for (const [i, s] of practicePlan(seed, 0).entries()) {
      tick(1150)
      press(s.moreSide)
      click(i === 3 ? '查看练习结果' : '继续练习')
    }
    expect(records).toHaveLength(0)
    click('开始正式测验')
    for (const [i, s] of dotPlan(seed, 24).entries()) {
      if (i && i % 6 === 0) click('继续正式测验')
      tick(550)
      expect(document.querySelector('[data-dot-trial]')?.getAttribute('data-stage')).toBe('array')
      expect(document.querySelectorAll('[data-array-side="left"] circle').length).toBe(s.left.length)
      tick(300)
      await act(async () => {
        press(s.moreSide)
      })
      if (i === 0) {
        await act(async () => {
          click('重试保存本题')
        })
        expect(records[0]).toEqual(records[1])
      }
    }
    expect(records).toHaveLength(25)
    expect(final).toHaveBeenCalledTimes(1)
  })
  it('tracks premature, missed, interrupted and blocked display independently', () => {
    const s = dotPlan(seed, 24)[0],
      finish = vi.fn()
    const mounted = render(<DotTrial s={s} practice={false} keyboardOnly finish={finish} />)
    press('left')
    tick(5100)
    expect(finish.mock.calls[0][0]).toMatchObject({ premature: true, interrupted: false, response: null })
    mounted.unmount()
    const other = render(<DotTrial s={s} practice={false} keyboardOnly finish={finish} />)
    tick(550)
    fireEvent(window, new Event('blur'))
    expect(finish.mock.calls[1][0]).toMatchObject({ interrupted: true, response: null, hiddenAtMs: null })
    other.unmount()
    vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      width: 60,
      height: 60,
      left: 0,
      right: 60,
      top: 0,
      bottom: 60,
      x: 0,
      y: 0,
      toJSON() {
        return {}
      },
    }))
    render(<DotTrial s={s} practice={false} keyboardOnly finish={finish} />)
    expect(screen.getByRole('button', { name: '重新检查显示' })).toBeTruthy()
    tick(6000)
    expect(finish).toHaveBeenCalledTimes(2)
  })
})
