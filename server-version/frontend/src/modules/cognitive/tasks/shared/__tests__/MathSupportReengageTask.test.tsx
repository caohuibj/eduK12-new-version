import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { LearningStepResponse } from '../LearningExperimentTask'
import { MathSupportReengageTask } from '../MathSupportReengageTask'

it('uses the authoritative error decision and shows the hint only after it is requested', async () => {
  const choices = [{ key: 'A' as const, text: '20' }, { key: 'B' as const, text: '22' }]
  const responses: LearningStepResponse[] = [
    { revision: 1, status: 'ACTIVE', view: { phase: 'mathReengageItem', item: { itemId: 'item', prompt: '18 + 4 = ?', choices },
      practice: false, retry: false, index: 1, count: 6, remainingMs: 45_000 } },
    { revision: 2, status: 'ACTIVE', view: { phase: 'mathReengageDecision', itemId: 'item', message: '这次答案还不正确。',
      choices: [{ key: 'hint_retry', label: '先看一步提示' }] } },
    { revision: 3, status: 'ACTIVE', view: { phase: 'mathReengageItem', item: { itemId: 'item', prompt: '18 + 4 = ?', choices },
      practice: false, retry: true, index: 1, count: 6, remainingMs: 45_000, hint: '可先凑成整十。' } },
  ]
  const advance = vi.fn(async () => responses.shift()!)
  render(<MathSupportReengageTask initialRevision={0} advance={advance} onLocked={async () => undefined} />)
  fireEvent.click(screen.getByRole('button', { name: '进入活动' }))
  fireEvent.click(await screen.findByRole('button', { name: '20' }))
  fireEvent.click(screen.getByRole('button', { name: '确认本题' }))
  expect(await screen.findByText('这次答案还不正确。')).toBeVisible()
  expect(screen.queryByText('可先凑成整十。')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '先看一步提示' }))
  expect(await screen.findByText('可先凑成整十。')).toBeVisible()
  expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'choose', itemId: 'item', selection: 'hint_retry' } }, 2)
})
