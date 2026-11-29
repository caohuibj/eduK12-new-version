import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Task } from '../Task'
import { StudyItem } from '../Items'
import { practiceStudy, schedule } from '../protocol'
const context = {
  sessionId: 'r',
  testType: 'repetitionpriming',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  randomSeed: 'school-form-01',
  config: { totalTrials: 12 },
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name: (label) => label === name }))
const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
async function flush() {
  await act(async () => {})
}
function host(save: (raw: Record<string, unknown>) => Promise<boolean>, finish = vi.fn(async () => {})) {
  function Host() {
    const [index, step] = useState(0)
    return (
      <Task
        trialIndex={index}
        taskContext={context}
        onTrialComplete={async (r) => {
          const ok = await save(r)
          if (ok) step((x) => x + 1)
          return ok
        }}
        onTaskComplete={finish}
      />
    )
  }
  return render(<Host />)
}
async function study() {
  click('显示整图')
  await advance(1584)
  click('通常用双手')
  await flush()
}
async function train(word = '铅笔') {
  click('开始练习')
  await study()
  click(word)
  click('确认选择')
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 160,
    height: 133,
    left: 80,
    top: 80,
    right: 240,
    bottom: 213,
    x: 80,
    y: 80,
    toJSON: () => ({}),
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
describe('repetition priming interactive entry', () => {
  it('moves through controlled encoding and distinct local practice, then saves 4 exposure and 8 test rows using the FINAL callback', async () => {
    const save = vi
        .fn<(r: Record<string, unknown>) => Promise<boolean>>()
        .mockResolvedValueOnce(false)
        .mockResolvedValue(true),
      finish = vi.fn(async () => {})
    host(save, finish)
    await train()
    expect(save).not.toHaveBeenCalled()
    click('开始正式测验')
    for (let i = 0; i < 4; i++) {
      await study()
      if (i === 0) {
        expect(save.mock.calls[0][0]).toMatchObject({ stage: 'study', interrupted: false })
        const before = { ...save.mock.calls[0][0] }
        click('重试保存')
        await flush()
        expect(save.mock.calls[1][0]).toEqual(before)
      }
    }
    click('左边')
    click('右边')
    const items = schedule(context.randomSeed, 12).slice(4)
    for (const [i, q] of items.entries()) {
      expect(screen.getByRole('button', { name: '确认选择' })).toBeDisabled()
      expect(document.querySelector('path[stroke-dasharray]')).toBeTruthy()
      if (i === 0) {
        fireEvent.blur(window)
        click('继续')
      } else {
        click(i === 1 ? '看过图，认不出' : i === 2 ? '跳过本题' : q.item.name)
        click('确认选择')
      }
      await flush()
    }
    expect(save).toHaveBeenCalledTimes(13)
    expect(save.mock.calls.slice(5, 8).map(([r]) => [r.choice, r.interrupted])).toEqual([
      [null, true],
      [-1, false],
      [null, false],
    ])
    expect(finish).toHaveBeenCalledOnce()
  })
  it('removes an interrupted image without replay and excludes an unsuccessful practice round', async () => {
    host(vi.fn())
    click('开始练习')
    click('显示整图')
    await advance(256)
    fireEvent.blur(window)
    expect(screen.queryByRole('img')).toBeNull()
    click('继续')
    click('铅笔')
    click('确认选择')
    expect(screen.queryByRole('button', { name: '开始正式测验' })).toBeNull()
    click('重新练习')
    expect(screen.getByRole('button', { name: '显示整图' })).toBeTruthy()
  })
  it('aborts if the study picture moves outside the viewport, retaining observed timing and no judgment', async () => {
    const done = vi.fn()
    render(<StudyItem item={practiceStudy} onDone={done} keyboardOnly={false} />)
    click('显示整图')
    await advance(352)
    vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 160,
      height: 133,
      left: -30,
      right: 130,
      top: 80,
      bottom: 213,
      x: -30,
      y: 80,
      toJSON: () => ({}),
    })
    await advance(32)
    click('继续')
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'study',
        interrupted: true,
        judgment: null,
        visibleMs: expect.any(Number),
      }),
    )
  })
})
