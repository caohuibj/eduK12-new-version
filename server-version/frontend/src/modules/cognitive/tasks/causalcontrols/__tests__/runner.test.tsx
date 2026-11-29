import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { CausalControlsTask } from '../CausalControlsTask'
import stories from '../stories.json'
import { gradeConfig, itemOrder } from '../protocol'
const randomSeed = 'reasoning-hand-keyed-01'
const config = { ...gradeConfig('primary'), totalTrials: 4 }
const context = {
  sessionId: 'story',
  testType: 'causalcontrols',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  config,
  randomSeed,
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const option = (n: number) => fireEvent.click(document.querySelector('[data-option-index="' + n + '"]')!)
function host(onSave = vi.fn(async (_: Record<string, unknown>) => true), onFinal = vi.fn(async () => {})) {
  function Host() {
    const [index, setIndex] = useState(0)
    return (
      <CausalControlsTask
        taskContext={context}
        trialIndex={index}
        onTrialComplete={async (row) => {
          const saved = await onSave(row)
          if (saved) setIndex((n) => n + 1)
          return saved
        }}
        onTaskComplete={onFinal}
      />
    )
  }
  render(<Host />)
  return { onSave, onFinal }
}
const begin = () => {}
const answer = (values: (number | null)[]) => {
  for (const v of values) {
    if (v === null) click('跳过本问')
    else {
      option(v)
      click('确认本问')
    }
  }
}
afterEach(cleanup)
describe('causalcontrols participant sequence', () => {
  it('keeps training private, requires comprehension, presents the frozen plan and finishes once', async () => {
    const { onSave, onFinal } = host()
    click('开始练习')
    begin()
    answer([1, 1])
    expect(screen.queryByText('开始正式测验')).toBeNull()
    click('再练一次')
    begin()
    answer([0, 0])
    click('开始正式测验')
    expect(onSave).not.toHaveBeenCalled()
    const order = itemOrder('primary', 4, randomSeed)
    for (let i = 0; i < 4; i++) {
      if (i) click('阅读下一题')
      expect(document.querySelector('[data-reasoning-item]')?.getAttribute('data-reasoning-item')).toBe(
        order[i],
      )
      expect(screen.queryByText('根据这份独立记录，哪句话最有依据？')).toBeNull()
      if (i === 1) fireEvent(window, new Event('blur'))
      answer([null, 0])
      await act(async () => {})
      expect(onSave).toHaveBeenLastCalledWith({ itemId: order[i], answers: [null, 0], interrupted: i === 1 })
    }
    expect(onSave).toHaveBeenCalledTimes(4)
    expect(onFinal).toHaveBeenCalledTimes(1)
  })
  it('retains the original completed response across a failed save', async () => {
    const save = vi.fn(async (_: Record<string, unknown>) => true).mockResolvedValueOnce(false)
    host(save)
    click('开始练习')
    begin()
    answer([0, 0])
    click('开始正式测验')
    begin()
    answer([1, 1])
    await act(async () => {})
    click('重试保存本题')
    await act(async () => {})
    expect(save.mock.calls[0][0]).toEqual(save.mock.calls[1][0])
    expect(screen.getByText('阅读下一题')).toBeTruthy()
  })
  it('ships the formal prompts without a scoring key or training solution', () => {
    for (const item of stories.items) {
      expect(item).not.toHaveProperty('answers')
      expect(item).not.toHaveProperty('explanations')
      expect(item.id).not.toBe(stories.practice.id)
    }
  })
})
