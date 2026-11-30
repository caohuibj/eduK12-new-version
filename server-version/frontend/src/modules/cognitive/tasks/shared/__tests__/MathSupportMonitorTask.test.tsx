import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { LearningStepResponse } from '../LearningExperimentTask'
import { MathSupportMonitorTask } from '../MathSupportMonitorTask'

it('separates the probability judgment from the question and locks each independently', async () => {
  const responses: LearningStepResponse[] = [
    { revision: 2, status: 'ACTIVE', view: { phase: 'mathMonitorJudgment', options: [0, 25, 50, 75, 100], ruleId: 'K1',
      prompt: '你有多大把握能答对下一题？', index: 1, count: 8, itemId: 'first', remainingMs: 45_000 } },
    { revision: 3, status: 'ACTIVE', view: { phase: 'mathMonitorAnswer', practice: false, index: 1, count: 8, remainingMs: 45_000,
      item: { itemId: 'first', prompt: '输入 28 会得到什么？', choices: [{ key: 'A', text: '22' }, { key: 'B', text: '24' }] } } },
    { revision: 4, status: 'LOCKED', view: null },
  ]
  const advance = vi.fn(async () => responses.shift()!)
  const onLocked = vi.fn(async () => undefined)
  render(<MathSupportMonitorTask initialRevision={1} advance={advance} onLocked={onLocked} />)
  fireEvent.click(screen.getByRole('button', { name: '进入活动' }))
  const probability = await screen.findByRole('button', { name: '75%' })
  expect(screen.queryByText('输入 28 会得到什么？')).not.toBeInTheDocument()
  fireEvent.click(probability)
  expect(await screen.findByText('输入 28 会得到什么？')).toBeVisible()
  expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'judge', itemId: 'first', value: 75 } }, 2)
  expect(screen.queryByRole('button', { name: '75%' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '22' }))
  fireEvent.click(screen.getByRole('button', { name: '确认答案' }))
  expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'answer', itemId: 'first', optionKey: 'A' } }, 3)
  await screen.findByRole('button', { name: '进入活动' })
  expect(onLocked).toHaveBeenCalledTimes(1)
})
