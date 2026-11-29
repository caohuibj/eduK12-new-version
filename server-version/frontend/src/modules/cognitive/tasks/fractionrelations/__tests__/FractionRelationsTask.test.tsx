import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FractionRelationsTask } from '../FractionRelationsTask'

const context = { testType: 'fractionrelations', engineVersion: '1.0.0', scoringVersion: '1.0.0', configVersion: '1.0.0',
  sessionId: 's', attemptNo: 1, randomSeed: 'fractions-golden', config: { totalTrials: 10 } }
afterEach(cleanup)
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
function visible(side: string) {
  return screen.getByRole('img', { name: new RegExp('^' + side + '边分数 ') }).getAttribute('data-fraction')!
}
function actualAnswer() {
  const [a, b] = visible('左').split('/').map(Number), [c, d] = visible('右').split('/').map(Number)
  return a * d === b * c ? '相等' : a * d > b * c ? '左边较大' : '右边较大'
}
function start() { click('开始练习'); click('学过，继续') }
function practice() {
  start()
  for (let i = 0; i < 5; i++) {
    click(actualAnswer())
    click('确认选择')
    expect(screen.getByLabelText('练习解析：正确')).toBeInTheDocument()
    click(i === 4 ? '开始正式测验' : '继续练习')
  }
}
describe('fraction relations 1.0 runner', () => {
  it('checks curriculum experience before showing the first item', () => {
    const save = vi.fn()
    render(<FractionRelationsTask taskContext={context} trialIndex={0} onTrialComplete={save} />)
    click('开始练习'); click('还没有学过')
    expect(screen.getByText('本次先不进入练习')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '确认选择' })).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })
  it('teaches the fraction comparison, prevents practice writes, and preserves the frozen formal fractions and responses', async () => {
    const records: Record<string, unknown>[] = []
    const final = vi.fn().mockResolvedValue(undefined)
    function Host() {
      const [i, setI] = useState(0)
      return <FractionRelationsTask taskContext={context} trialIndex={i} onTaskComplete={final}
        onTrialComplete={async p => { records.push(p); setI(n => n + 1); return true }} />
    }
    render(<Host />)
    practice()
    expect(records).toHaveLength(0)
    const expected = [["equivalent-6","1/2","5/10"],["sameDenominator-4","7/10","3/10"],["sameDenominator-1","1/5","3/5"],["sameNumerator-2","3/4","3/8"],["congruent-6","5/10","3/7"],["equivalent-3","2/8","1/4"],["sameNumerator-1","2/5","2/3"],["incongruent-6","4/7","5/10"],["incongruent-3","5/8","3/4"],["congruent-3","1/4","3/8"]]
    for (const [i, [id, left, right]] of expected.entries()) {
      expect([visible('左'), visible('右')]).toEqual([left, right])
      const chosen = actualAnswer()
      click(i === 0 ? '暂时不会' : chosen)
      if (i === 1) fireEvent(window, new Event('blur'))
      await act(async () => { click('确认选择') })
      expect(records[i]).toEqual({ itemId: id, left: left.split('/').map(Number), right: right.split('/').map(Number),
        answer: i === 0 ? null : chosen === '左边较大' ? 'left' : chosen === '相等' ? 'equal' : 'right', interrupted: i === 1 })
    }
    expect(final).toHaveBeenCalledTimes(1)
  })
  it('explains wrong choices and requires another complete rehearsal before admission', () => {
    const save = vi.fn()
    render(<FractionRelationsTask taskContext={context} trialIndex={0} onTrialComplete={save} />)
    start()
    for (let i = 0; i < 5; i++) {
      click(i === 0 ? '暂时不会' : actualAnswer()); click('确认选择')
      if (i === 0) expect(screen.getByLabelText('练习解析：错误')).toHaveTextContent('每份一样大')
      if (i < 4) click('继续练习')
    }
    expect(screen.queryByRole('button', { name: '开始正式测验' })).toBeNull()
    click('重新练习')
    start()
    expect(visible('左')).toBe('5/8')
    expect(save).not.toHaveBeenCalled()
  })
})
