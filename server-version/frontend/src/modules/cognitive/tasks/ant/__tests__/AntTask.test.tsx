import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AntTask } from '../AntTask'
import { AntTrial, type Observation } from '../AntTrial'
import { formalPlan, practicePlan, type Direction, type Stimulus } from '../protocol'

const seed = 'ant-balanced-golden'
const context = { testType: 'ant', engineVersion: '2.0.0', scoringVersion: '2.0.0', configVersion: '2.0.0',
  attemptNo: 1, sessionId: 's', randomSeed: seed, config: { totalTrials: 48 } }
const epoch = 1_800_000_000_000
beforeEach(() => {
  vi.useFakeTimers({ now: epoch, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now() - epoch)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(work => window.setTimeout(() => work(performance.now()), 1))
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => window.clearTimeout(id))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
function key(direction: Direction, repeat = false) {
  const event = new KeyboardEvent('keydown', { key: direction === 'left' ? 'ArrowLeft' : 'ArrowRight', repeat, bubbles: true })
  Object.defineProperty(event, 'timeStamp', { value: performance.now() })
  fireEvent(window, event)
}
function answer(stimulus: Stimulus, direction = stimulus.direction) {
  tick(stimulus.preCueMs + 720)
  expect(document.querySelector('[data-ant-stage="target"] .ant-target')).toHaveTextContent(stimulus.direction === 'left' ? '←' : '→')
  key(direction)
}
function runPractice(round: number, succeed: boolean) {
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  for (const [i, stimulus] of practicePlan(seed, round).entries()) {
    if (succeed) answer(stimulus)
    tick(6100)
    expect(screen.getByLabelText(succeed ? '练习解析：正确' : '练习解析：错误')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: i === 7 ? '查看练习结果' : '继续下一题' }))
  }
}
describe('ANT arrow runner 2.0.0', () => {
  it('matches independent historical condition and jitter digests across profiles and guided rounds', () => {
    const plans = [formalPlan(seed, 48), formalPlan(seed, 96), formalPlan(seed, 288), practicePlan(seed, 0), practicePlan(seed, 2)]
    const hashes = plans.map(plan => {
      const cells = plan.map(s => [s.cue, s.flanker, s.location, s.direction, s.preCueMs].join('/')).join(',')
      return createHash('sha256').update(cells).digest('hex')
    })
    // The standard 96-trial profile uses the first complete block of the historical 288-trial task.
    expect(hashes).toEqual([
      '943cd74b4fe70896a32c18158fd7f0dbec464e460c654084953009038d050675',
      'a6f715d68f5e1dcd21a967076c95f81bd0c3b1aa309bca25f3ada5269068f57c',
      '71f1a22fb4d3567a78a85a7930d37a2ad4cb1de32fadb56f32f790a5006627ae',
      '5fa72e6fa295100580c68d72a7cfa37168fba99580422f1423764de6e7768620',
      'aa18a25d190cc9ef0e24b3d5f48e2abe17c5c0f7b0ab221696dbe26b5e555e56',
    ])
  })
  it('requires practice feedback and persists only the 48 completed formal trials, once', async () => {
    const records: Record<string, unknown>[] = []
    const complete = vi.fn().mockResolvedValue(undefined)
    function Host() {
      const [index, setIndex] = useState(0)
      return <AntTask taskContext={context} trialIndex={index} onTaskComplete={complete} onTrialComplete={async data => {
        records.push(data); setIndex(i => i + 1); return true
      }} />
    }
    render(<Host />)
    runPractice(0, false)
    expect(screen.queryByText('开始正式测验')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重新练习' }))
    runPractice(1, true)
    expect(records).toHaveLength(0)
    fireEvent.click(screen.getByText('开始正式测验'))
    for (const stimulus of formalPlan(seed, 48)) {
      answer(stimulus)
      key(stimulus.direction === 'left' ? 'right' : 'left')
      tick(4050)
    }
    await act(async () => {})
    expect(records).toHaveLength(48)
    expect(complete).toHaveBeenCalledTimes(1)
    expect(records[0]).toMatchObject({ ...formalPlan(seed, 48)[0], interrupted: false, premature: false,
      answer: { input: 'keyboard', direction: 'right' } })
  })
  it('retries the captured final trial after rejection or false, then retries only FINAL', async () => {
    const append = vi.fn<(data: Record<string, unknown>) => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('storage error')).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const complete = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    function Host() {
      const [index, setIndex] = useState(47)
      return <AntTask taskContext={context} trialIndex={index} onTaskComplete={complete} onTrialComplete={async data => {
        const accepted = await append(data)
        if (accepted) setIndex(48)
        return accepted
      }} />
    }
    render(<Host />)
    runPractice(0, true)
    fireEvent.click(screen.getByText('开始正式测验'))
    answer(formalPlan(seed, 48)[47])
    tick(4050)
    await act(async () => {})
    expect(screen.getByText('这题的记录尚未保存')).toBeInTheDocument()
    expect(document.querySelector('[data-ant-stage]')).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
      fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    })
    expect(append).toHaveBeenCalledTimes(2)
    expect(complete).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试保存' })) })
    expect(append).toHaveBeenCalledTimes(3)
    expect(new Set(append.mock.calls.map(([data]) => data)).size).toBe(1)
    expect(complete).toHaveBeenCalledTimes(1)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试提交' })) })
    expect(complete).toHaveBeenCalledTimes(2)
    expect(append).toHaveBeenCalledTimes(3)
    expect(screen.getByLabelText('正式试次完成')).toBeInTheDocument()
  })
  it('stops after a third unsuccessful round without submitting practice', () => {
    const save = vi.fn()
    render(<AntTask taskContext={context} trialIndex={0} onTrialComplete={save} />)
    for (let round = 0; round < 3; round++) {
      runPractice(round, false)
      if (round < 2) fireEvent.click(screen.getByText('重新练习'))
    }
    expect(screen.getByLabelText('练习结束')).toHaveTextContent('本次停在练习阶段')
    expect(save).not.toHaveBeenCalled()
  })
  it('records interruption and premature input, ignores held keys, and preserves a timeout', () => {
    const finished = vi.fn<(t: Observation) => void>()
    const stimulus = formalPlan(seed, 48)[0]
    render(<AntTrial stimulus={stimulus} practice={false} keyboardOnly onFinish={finished} />)
    expect(screen.queryByRole('button')).toBeNull()
    tick(10)
    key('left')
    fireEvent(window, new Event('blur'))
    tick(stimulus.preCueMs + 710)
    key('right', true)
    tick(4050)
    expect(finished).toHaveBeenCalledTimes(1)
    expect(finished).toHaveBeenCalledWith(expect.objectContaining({ answer: null, interrupted: true, premature: true }))
  })
})
