import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { LearningStepResponse } from '../LearningExperimentTask'
import { MathSupportChallengeTask } from '../MathSupportChallengeTask'

it('locks a neutral practice choice before the server displays its question', async () => {
  const responses: LearningStepResponse[] = [
    { revision: 2, status: 'ACTIVE', view: { phase: 'mathChallengeOffer', round: 1, count: 12, promptIdle: false,
      remainingMs: 60_000, choices: [
        { side: 'left', label: '练习A', points: 1, tier: 1, maxSeconds: 45 },
        { side: 'right', label: '练习B', points: 2, tier: 2, maxSeconds: 45 },
      ] } },
    { revision: 3, status: 'ACTIVE', view: { phase: 'mathChallengeItem', step: 'execute', index: 1, count: 12, remainingMs: 45_000,
      item: { itemId: 'chosen', prompt: '14 + 8 = ?', choices: [{ key: 'A', text: '22' }, { key: 'B', text: '24' }] } } },
  ]
  const advance = vi.fn(async () => responses.shift()!)
  render(<MathSupportChallengeTask initialRevision={1} advance={advance} onLocked={async () => undefined} />)
  fireEvent.click(screen.getByRole('button', { name: '进入活动' }))
  const offer = await screen.findByRole('button', { name: /练习B/ })
  expect(screen.queryByText('14 + 8 = ?')).not.toBeInTheDocument()
  fireEvent.click(offer)
  expect(await screen.findByText('14 + 8 = ?')).toBeVisible()
  expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'chooseOffer', round: 1, side: 'right' } }, 2)
})
