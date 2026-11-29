import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { AlertingCueTask } from '../AlertingCueTask'
import { answer, plan, practice, timing, stimulusVersion, type Item } from '../protocol'
import { TwoStageTrial } from '../../shared/TwoStageChoiceTask'
const total = 24,
  seed = 'alertingcue-independent',
  epoch = 1_800_000_000_000
const context = {
  testType: 'alertingcue',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  sessionId: 's',
  randomSeed: seed,
  config: { totalTrials: total, stimulusSetVersion: stimulusVersion },
}
beforeEach(() => {
  vi.useFakeTimers({ now: epoch, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now() - epoch)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) =>
    window.setTimeout(() => fn(performance.now()), 1),
  )
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => window.clearTimeout(id))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const click = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }))
const tick = (n: number) =>
  act(() => {
    vi.advanceTimersByTime(n)
  })
function press(key: string, repeat = false) {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, repeat })
  Object.defineProperty(e, 'timeStamp', { value: performance.now() })
  fireEvent(window, e)
}
function respond(q: Item, training: boolean) {
  const t = timing(q, training)
  tick(t.fixMs + 10)
  expect(document.querySelector('[data-sequence-stage="cue"] [data-stimulus="cue"]')?.textContent).toBe(
    q.warning ? '○' : '+',
  )
  tick(t.cueMs + t.gapMs + 280)
  expect(document.querySelector('[data-sequence-stage="target"] [data-stimulus="target"]')?.textContent).toBe(
    q.direction === 'left' ? '←' : '→',
  )
  press(answer(q) === 0 ? 'ArrowLeft' : 'ArrowRight')
  tick(5)
}
function train() {
  click('开始练习')
  for (const [i, q] of practice(0).entries()) {
    respond(q, true)
    expect(screen.getByLabelText('练习解析：正确')).toBeInTheDocument()
    click(i === 3 ? '开始正式测验' : '继续练习')
  }
}
describe('非空间预警提示反应', () => {
  it('keeps all practice local and retries the exact final row without presenting it again', async () => {
    const append = vi
      .fn<(r: Record<string, unknown>) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true)
    const finish = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue()
    function Host() {
      const [index, set] = useState(total - 1)
      return (
        <AlertingCueTask
          taskContext={context}
          trialIndex={index}
          onTrialComplete={async (row) => {
            const ok = await append(row)
            if (ok) set((i) => i + 1)
            return ok
          }}
          onTaskComplete={finish}
        />
      )
    }
    render(<Host />)
    train()
    expect(append).not.toHaveBeenCalled()
    respond(plan(seed, total)[total - 1], false)
    await act(async () => {})
    expect(screen.getByText('本题尚未保存')).toBeInTheDocument()
    await act(async () => {
      click('重试保存')
    })
    expect(append.mock.calls[0][0]).toBe(append.mock.calls[1][0])
    expect(append.mock.calls[0][0]).toMatchObject({ input: 'keyboard', premature: false, interrupted: false })
    await act(async () => {
      click('重试提交')
    })
    expect(append).toHaveBeenCalledTimes(2)
    expect(finish).toHaveBeenCalledTimes(2)
  })
  it('keeps a premature response, interruption and timeout separate and ignores held keys', () => {
    const done = vi.fn(),
      q = plan(seed, total)[0],
      t = timing(q, false)
    render(<TwoStageTrial timing={t} cue="C" target="T" labels={['左', '右']} keyboardOnly onDone={done} />)
    tick(20)
    press('ArrowLeft')
    fireEvent(window, new Event('blur'))
    tick(t.fixMs + t.cueMs + t.gapMs + 160)
    press('ArrowRight', true)
    tick(t.windowMs + 40)
    expect(done).toHaveBeenCalledOnce()
    expect(done.mock.calls[0][0]).toMatchObject({
      choice: null,
      input: null,
      rtMs: null,
      premature: true,
      interrupted: true,
    })
  })
  it('gives corrective feedback on a missed practice item', () => {
    const save = vi.fn()
    render(<AlertingCueTask taskContext={context} trialIndex={0} onTrialComplete={save} />)
    click('开始练习')
    tick(7500)
    expect(screen.getByLabelText('练习解析：错误')).toBeInTheDocument()
    expect(save).not.toHaveBeenCalled()
  })
})
