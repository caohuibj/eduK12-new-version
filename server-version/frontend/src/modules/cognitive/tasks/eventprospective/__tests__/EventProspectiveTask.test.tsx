import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventProspectiveTask } from '../EventProspectiveTask'
import { CardScreen, Probe } from '../Screens'
import { baselineCount, plan } from '../protocol'
const context = {
  sessionId: 'example',
  testType: 'eventprospective',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  config: { totalTrials: 25 },
  randomSeed: 'example',
}
const button = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
afterEach(cleanup)
describe('event-based prospective memory', () => {
  it('balances both independent card features and defers the first target', () => {
    for (const total of [25, 49, 73])
      for (const seed of ['a', 'b', 'c']) {
        const { cards, target } = plan(seed, total),
          cut = baselineCount(total)
        expect(cards).toHaveLength(total - 1)
        expect(cards.slice(cut, cut + 2).every((c) => c.badge !== target)).toBe(true)
        for (let i = 0; i < cards.length; i += 8)
          expect(new Set(cards.slice(i, i + 8).map((c) => c.badge + c.shape)).size).toBe(8)
        expect(cards.filter((c) => c.period === 'intention' && c.badge === target)).toHaveLength(cut / 2)
      }
  })
  it('gates progress without exposing the later intention or writing practice observations', () => {
    const append = vi.fn()
    render(<EventProspectiveTask trialIndex={0} taskContext={context} onTrialComplete={append} />)
    for (let attempt = 0; attempt < 3; attempt++) {
      button('开始练习')
      expect(screen.queryByRole('button', { name: '特别键' })).toBeNull()
      button('方形')
      button(attempt === 2 ? '结束练习' : '重看规则')
    }
    expect(screen.getByText('本次停在练习阶段')).toBeTruthy()
    expect(append).not.toHaveBeenCalled()
  })
  it('excludes an interrupted card and records its outcome only once', () => {
    const done = vi.fn()
    render(<CardScreen shape="圆形" badge="太阳" special keyboardOnly={false} onDone={done} />)
    fireEvent(window, new Event('blur'))
    button('继续测验')
    button('继续测验')
    expect(done).toHaveBeenCalledTimes(1)
    expect(done.mock.calls[0][0]).toMatchObject({ action: null, input: null, interrupted: true })
  })
  it('keeps the two parts of the retrospective probe independent', () => {
    const done = vi.fn()
    render(<Probe onDone={done} />)
    button('记不清')
    expect(done).not.toHaveBeenCalled()
    button('特别键')
    expect(done).toHaveBeenCalledWith({
      kind: 'probe',
      badge: '记不清',
      action: '特别键',
      interrupted: false,
    })
  })
})
