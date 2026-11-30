import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MathSupportCoreTask } from '../MathSupportCoreTask'
import type { LearningStepResponse } from '../LearningExperimentTask'

it('selects, revises, confirms and receives the existing locked acknowledgement', async () => {
  const advance = vi.fn().mockResolvedValueOnce({
    status: 'ACTIVE', revision: 11, view: { phase: 'mathCoreControl', step: 'instructions', canRetry: true },
  } satisfies LearningStepResponse).mockResolvedValueOnce({
    status: 'ACTIVE', revision: 12, view: {
      phase: 'mathCoreItem', practice: true, index: 1, count: 2, idlePrompt: false,
      item: { itemId: 'card-1', prompt: '数一数', choices: [{ key: 'A', text: '两个' }, { key: 'B', text: '三个' }],
        readAloud: '请数一数手上的圆片。' },
    },
  } satisfies LearningStepResponse).mockResolvedValueOnce({
    status: 'ACTIVE', revision: 13, view: {
      phase: 'mathCoreControl', step: 'practiceFeedback', canRetry: true,
      feedback: { itemId: 'card-1', choice: 'B', answer: 'B', explanation: '一共有三个圆片。' },
    },
  } satisfies LearningStepResponse).mockResolvedValueOnce({
    status: 'LOCKED', revision: 14, view: null,
  } satisfies LearningStepResponse)
  const locked = vi.fn(async () => {})
  render(<MathSupportCoreTask initialRevision={10} advance={advance} onLocked={locked} />)
  fireEvent.click(screen.getByRole('button', { name: '进入活动' }))
  fireEvent.click(await screen.findByRole('button', { name: '开始练习' }))
  fireEvent.click(await screen.findByRole('button', { name: '两个' }))
  fireEvent.click(screen.getByRole('button', { name: '三个' }))
  expect(advance).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: '确认本题' }))
  expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'answer', itemId: 'card-1', choice: 'B' } }, 12)
  expect(await screen.findByText('一共有三个圆片。')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '结束本活动' }))
  await vi.waitFor(() => expect(locked).toHaveBeenCalledTimes(1))
})
