import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { PostErrorTask } from '../PostErrorTask'
import { materialVersion, practice, schedule, type ArrowItem } from '../../shared/error-monitoring-protocol'
const kind = 'posterroradjustment',
  seed = 'demo-posterroradjustment',
  epoch = 1800000000000
const ctx = {
  sessionId: 's',
  configVersion: '1.0.0',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  attemptNo: 1,
  testType: kind,
  randomSeed: seed,
  config: { totalTrials: 32, stimulusSetVersion: materialVersion(kind) },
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
function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}
function key(value: string) {
  const e = new KeyboardEvent('keydown', { key: value, bubbles: true })
  Object.defineProperty(e, 'timeStamp', { value: performance.now() })
  fireEvent(window, e)
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}
function choose(q: ArrowItem) {
  tick(590)
  key(q.center ? 'ArrowRight' : 'ArrowLeft')
  tick(4)
}
async function flush() {
  await act(async () => {})
}
describe('错误后的行为调整', () => {
  it('completes instruction and independent practice before persisting the actual formal response', async () => {
    const append = vi.fn().mockResolvedValue(true),
      finish = vi.fn().mockResolvedValue(undefined)
    render(<PostErrorTask taskContext={ctx} trialIndex={31} onTrialComplete={append} onTaskComplete={finish} />)
    click('开始练习')
    for (const [index, q] of practice(kind, seed, 0).entries()) {
      choose(q)
      expect(screen.getByLabelText('练习解析：正确')).toBeInTheDocument()
      click(index === 3 ? '开始正式测验' : '继续练习')
    }
    expect(append).not.toHaveBeenCalled()
    choose(schedule(kind, seed, 32)[31])
    await flush()
    expect(append).toHaveBeenCalledOnce()
    expect(append.mock.calls[0][0]).toMatchObject({ input: 'keyboard', premature: false, interrupted: false })
    expect(finish).toHaveBeenCalledOnce()
  })
  it('rejects an unknown frozen configuration', () => {
    render(
      <PostErrorTask
        taskContext={{ ...ctx, config: { ...ctx.config, totalTrials: 41 } }}
        trialIndex={0}
        onTrialComplete={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
