import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { LearningStepResponse } from '../LearningExperimentTask'
import { MathSupportRestudyTask } from '../MathSupportRestudyTask'

it('keeps detail separate from the selection and clears it when restudy starts', async () => {
  const responses: LearningStepResponse[] = [
    { revision: 1, status: 'ACTIVE', view: { phase: 'mathRestudyFeedback', round: 1, condition: 'self', count: 4, remainingMs: 100_000,
      rows: Array.from({ length: 12 }, (_, index) => ({ index, ruleId: 'K' + (index + 1), itemId: 'item' + index, status: 'SKIPPED' })) } },
    { revision: 2, status: 'ACTIVE', view: { phase: 'mathRestudyFeedbackDetail', round: 1, itemId: 'item0', ruleId: 'K1',
      selectedText: null, status: 'SKIPPED', correctText: '15' } },
    { revision: 3, status: 'ACTIVE', view: { phase: 'mathRestudyStudy', round: 1, index: 1, count: 4, initial: false, cardToken: 'current',
      duration: 6_000, remainingMs: 6_000, card: { ruleId: 'K2', title: '规则卡 K2', instruction: '按照规则算一算',
        rule: '先加 3', examples: [{ input: 2, output: 5 }] } } },
  ]
  const advance = vi.fn(async () => responses.shift()!)
  render(<MathSupportRestudyTask initialRevision={0} advance={advance} onLocked={async () => undefined} />)
  fireEvent.click(screen.getByRole('button', { name: '进入活动' }))
  fireEvent.click(await screen.findByRole('button', { name: 'K1 · 已跳过' }))
  expect(await screen.findByText('正确选项 · 15')).toBeVisible()
  expect(screen.getByRole('button', { name: '开始重学' })).toBeDisabled()
  for (const index of [1, 2, 3, 4]) fireEvent.click(screen.getByRole('button', { name: '选择 K' + index }))
  fireEvent.click(screen.getByRole('button', { name: '上移 K2' }))
  fireEvent.click(screen.getByRole('button', { name: '开始重学' }))
  expect(await screen.findByText('规则卡 K2')).toBeVisible()
  expect(screen.queryByText('正确选项 · 15')).not.toBeInTheDocument()
  expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'startRestudy', round: 1, indices: [1, 0, 2, 3] } }, 2)
})
