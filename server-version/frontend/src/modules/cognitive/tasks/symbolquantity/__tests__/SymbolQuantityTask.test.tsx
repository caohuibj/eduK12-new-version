import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SymbolQuantityTask } from '../SymbolQuantityTask'

const context = { testType: 'symbolquantity', engineVersion: '1.0.0', scoringVersion: '1.0.0', configVersion: '1.0.0',
  sessionId: 's', attemptNo: 1, randomSeed: 'arrays-golden', config: { totalTrials: 16 } }
afterEach(cleanup)
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const optionButtons = () => within(screen.getByRole('group', { name: '请选择一个答案' })).getAllByRole('button')
function answerIndex() {
  const buttons = optionButtons()
  const numerical = screen.queryByLabelText(/^目标数字 /)
  if (numerical) return buttons.findIndex(b => b.querySelectorAll('[data-dot]').length === Number(numerical.textContent))
  const n = screen.getByRole('img', { name: '目标点阵' }).querySelectorAll('[data-dot]').length
  return buttons.findIndex(b => b.getAttribute('aria-label') === '数字 ' + n)
}
function mask(node: Element) {
  return [...node.children].reduce((m, cell, i) => m + (cell.querySelector('[data-dot]') ? 2 ** i : 0), 0)
}
function practice() {
  click('开始练习'); click('我认识这些数字，也会数点')
  for (let i = 0; i < 4; i++) {
    fireEvent.click(optionButtons()[answerIndex()])
    click('确认选择')
    expect(screen.getByLabelText('练习解析：正确')).toBeInTheDocument()
    click(i === 3 ? '开始正式测验' : '继续练习')
  }
}
describe('symbol–quantity runner', () => {
  it('requires familiarity with numbers and counting before entering rehearsal', () => {
    const save = vi.fn()
    render(<SymbolQuantityTask taskContext={context} trialIndex={0} onTrialComplete={save} />)
    click('开始练习'); click('还不熟悉')
    expect(screen.getByText('本次先不进入练习')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '确认选择' })).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })
  it('renders and scores selections from the independent masks, including skip and interruption', async () => {
    const records: Record<string, unknown>[] = [], complete = vi.fn().mockResolvedValue(undefined)
    function Host() {
      const [i, setI] = useState(0)
      return <SymbolQuantityTask taskContext={context} trialIndex={i} onTaskComplete={complete}
        onTrialComplete={async p => { records.push(p); setI(n => n + 1); return true }} />
    }
    render(<Host />)
    practice()
    expect(records).toHaveLength(0)
    const ids = [
      "test:dotsToNumber:5:546:equalArea:c488",
      "test:dotsToNumber:8:789:fixedDot:3cb1",
      "test:dotsToNumber:6:756:equalArea:1515",
      "test:dotsToNumber:4:543:equalArea:4c01",
      "test:numberToDots:4:543:fixedDot:187-c101-8420",
      "test:numberToDots:2:432:equalArea:1980-302-4080",
      "test:dotsToNumber:7:876:fixedDot:1e07",
      "test:numberToDots:3:342:equalArea:2a0-630-8004",
      "test:dotsToNumber:3:342:fixedDot:1480",
      "test:numberToDots:9:789:fixedDot:7152-b196-15ed",
      "test:numberToDots:5:546:fixedDot:5a1-4818-9132",
      "test:numberToDots:7:678:equalArea:7848-60b6-84bd",
      "test:numberToDots:8:879:fixedDot:a768-14e3-af34",
      "test:numberToDots:6:765:equalArea:12a7-449c-5288",
      "test:dotsToNumber:9:789:equalArea:d88f",
      "test:dotsToNumber:2:432:fixedDot:c0"
    ]
    for (const [i, id] of ids.entries()) {
      const [, dir, n, alternatives, ink, bitmasks] = id.split(':')
      const buttons = optionButtons()
      const arrays = dir === 'numberToDots' ? buttons.map(b => within(b).getByRole('img')) : [screen.getByRole('img', { name: '目标点阵' })]
      const visibleCounts = arrays.map(a => a.querySelectorAll('[data-dot]').length)
      expect(visibleCounts).toEqual(dir === 'numberToDots' ? alternatives.split('').map(Number) : [Number(n)])
      expect(arrays.map(mask)).toEqual(bitmasks.split('-').map(h => parseInt(h, 16)))
      for (const [j, array] of arrays.entries()) {
        const widths = [...array.querySelectorAll<HTMLElement>('[data-dot]')].map(d => parseFloat(d.style.width))
        const expected = ink === 'fixedDot' ? 61 : 78 * Math.sqrt(2 / visibleCounts[j])
        expect(widths.every(w => Math.abs(w - expected) < 0.001)).toBe(true)
      }
      const idx = answerIndex()
      expect(idx).toBe(alternatives.indexOf(n))
      if (i === 0) click('暂时不会')
      else fireEvent.keyDown(window, { key: 'abc'[idx] })
      if (i === 1) fireEvent(window, new Event('blur'))
      await act(async () => { click('确认选择') })
      expect(records[i]).toEqual({ itemId: id, answerIndex: i === 0 ? null : idx, interrupted: i === 1 })
    }
    expect(complete).toHaveBeenCalledTimes(1)
  })
  it('explains the matching quantity for a wrong response without persisting practice', () => {
    const save = vi.fn()
    render(<SymbolQuantityTask taskContext={context} trialIndex={0} onTrialComplete={save} />)
    click('开始练习'); click('我认识这些数字，也会数点')
    const target = screen.getByLabelText(/^目标数字 /).textContent
    fireEvent.click(optionButtons()[(answerIndex() + 1) % 3])
    click('确认选择')
    expect(screen.getByLabelText('练习解析：错误')).toHaveTextContent('目标数字是' + target)
    expect(save).not.toHaveBeenCalled()
  })
})
