import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CountingSpanTask } from '../CountingSpanTask'
import { CountScreen, RecallScreen } from '../CountingScreens'
import { countingSpanPlan } from '../protocol'

const context = { testType: 'countingspan', engineVersion: '1.0.0', scoringVersion: '1.0.0', configVersion: '1.0.0',
  sessionId: 's', attemptNo: 1, randomSeed: 'counting-span-golden', config: { totalTrials: 3 } }
afterEach(cleanup)
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const visibleNumber = () => screen.getByRole('img', { name: '点数图形' }).querySelectorAll('[data-shape=circle]').length
function count(n = visibleNumber()) {
  click(String(n))
  click('确认本屏')
  return n
}
function practice() {
  click('开始练习')
  count()
  click('继续练习')
  count()
  click('开始顺序练习')
  const first = count()
  const second = count()
  expect(screen.queryByRole('img', { name: '点数图形' })).toBeNull()
  click(String(first))
  click(String(second))
  click('确认回忆')
  click('开始正式测验')
}
describe('original counting span', () => {
  it('renders the independently calculated formal layouts, separating count, recall, practice and breaks', async () => {
    const records: Record<string, unknown>[] = []
    const final = vi.fn().mockResolvedValue(undefined)
    function Host() {
      const [index, setIndex] = useState(0)
      return <CountingSpanTask taskContext={context} trialIndex={index} onTaskComplete={final}
        onTrialComplete={async payload => { records.push(payload); setIndex(i => i + 1); return true }} />
    }
    render(<Host />)
    expect(screen.getByText(/一组中请留在本页/)).toBeInTheDocument()
    practice()
    expect(records).toHaveLength(0)
    const masks = [[183, 1567, 576, 2272], [1184, 583], [1456, 2370, 2064]]
    expect(countingSpanPlan(context.randomSeed, 3).map(s => s.masks)).toEqual(masks)
    for (const [i, set] of masks.entries()) {
      if (i > 0) {
        if (i === 2) expect(screen.getByText(/这组已从计分中排除/)).toBeInTheDocument()
        else expect(screen.queryByText(/这组已从计分中排除/)).toBeNull()
        click('开始下一组')
      }
      const answers: number[] = []
      for (const expected of set) {
        const board = screen.getByRole('img', { name: '点数图形' })
        const mask = Array.from(board.querySelectorAll('[data-shape]')).reduce((m, el, pos) =>
          m + (el.getAttribute('data-shape') === 'circle' ? 2 ** pos : 0), 0)
        expect(mask).toBe(expected)
        answers.push(count())
      }
      expect(screen.queryByRole('img', { name: '点数图形' })).toBeNull()
      if (i === 1) fireEvent(window, new Event('blur'))
      answers.forEach((n, j) => click(j === 1 ? '这一位记不清' : String(n)))
      await act(async () => { click('确认回忆') })
      expect(records[i]).toEqual({ masks: set, countAnswers: answers,
        recallAnswers: answers.map((n, j) => j === 1 ? null : n), interrupted: i === 1 })
    }
    expect(final).toHaveBeenCalledTimes(1)
  })
  it('requires counting mastery, changes the practice round, and stops after three failures', () => {
    const append = vi.fn()
    render(<CountingSpanTask taskContext={context} trialIndex={0} onTrialComplete={append} />)
    for (let round = 0; round < 3; round++) {
      click('开始练习')
      const n = visibleNumber()
      count(n === 7 ? 6 : 7)
      expect(screen.getByLabelText('练习解析：错误')).toHaveTextContent(String(n))
      click(round === 2 ? '结束练习' : '重看规则')
    }
    expect(screen.getByLabelText('练习结束')).toBeInTheDocument()
    expect(append).not.toHaveBeenCalled()
  })
  it('gives ordered-recall remediation when counting alone was correct', () => {
    const append = vi.fn()
    render(<CountingSpanTask taskContext={context} trialIndex={0} onTrialComplete={append} />)
    click('开始练习'); count(); click('继续练习'); count(); click('开始顺序练习')
    const a = count(), b = count()
    click(String(b)); click(String(a)); click('确认回忆')
    expect(screen.getByLabelText('练习解析：错误')).toHaveTextContent('你点对了圆')
    expect(screen.queryByText('开始正式测验')).toBeNull()
    expect(append).not.toHaveBeenCalled()
  })
  it('retains the final raw set across a failed write and retries FINAL independently', async () => {
    const append = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const final = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    function Host() {
      const [index, setIndex] = useState(2)
      return <CountingSpanTask taskContext={context} trialIndex={index} onTaskComplete={final}
        onTrialComplete={async data => { const ok = await append(data); if (ok) setIndex(3); return ok }} />
    }
    render(<Host />)
    practice(); click('开始下一组')
    const answers = [count(), count(), count()]
    answers.forEach(n => click(String(n)))
    await act(async () => { click('确认回忆') })
    expect(screen.queryByRole('img', { name: '点数图形' })).toBeNull()
    await act(async () => { click('重试保存'); click('重试保存') })
    expect(append).toHaveBeenCalledTimes(2)
    expect(append.mock.calls[0][0]).toBe(append.mock.calls[1][0])
    await act(async () => { click('重试提交') })
    expect(final).toHaveBeenCalledTimes(2)
    expect(append).toHaveBeenCalledTimes(2)
  })
  it('supports keyboard-only input, independent positional editing, and explicit skips', () => {
    const submit = vi.fn()
    const mounted = render(<CountScreen mask={73} position={0} length={2} keyboardOnly onDone={submit} />)
    expect(screen.getByRole('button', { name: '确认本屏' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '3' }), { detail: 1 })
    expect(screen.getByRole('button', { name: '确认本屏' })).toBeDisabled()
    fireEvent.keyDown(window, { key: '3' }); fireEvent.keyDown(window, { key: 'Enter' })
    expect(submit).toHaveBeenCalledWith(3)
    mounted.unmount()
    render(<RecallScreen length={3} keyboardOnly onDone={submit} />)
    fireEvent.keyDown(window, { key: '4' }); click('这一位记不清'); fireEvent.keyDown(window, { key: '2' })
    const box = screen.getByRole('group', { name: '各屏回忆位置' })
    fireEvent.click(within(box).getByRole('button', { name: '第1屏：4' }))
    fireEvent.keyDown(window, { key: '3' }); fireEvent.keyDown(window, { key: 'Enter' })
    expect(submit).toHaveBeenLastCalledWith([3, null, 2])
  })
})
