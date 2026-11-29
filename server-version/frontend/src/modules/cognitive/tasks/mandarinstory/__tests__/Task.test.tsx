import React from 'react'
import { fireEvent, screen, render, cleanup, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Task } from '../Task'
import { StoryRound } from '../StoryRound'
import { material } from '../protocol'
const ctx = {
  sessionId: 's',
  testType: 'mandarinstory',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  attemptNo: 1,
  randomSeed: 'story',
  config: { totalTrials: 2, stimulusSetVersion: material },
}
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
it('requires an audible practice check before starting the practice story', () => {
  const send = vi.fn()
  const { container } = render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={send} />)
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  expect(screen.getByRole('button', { name: '听清了，进入练习' })).toBeDisabled()
  fireEvent.ended(container.querySelector('audio')!)
  fireEvent.click(screen.getByRole('button', { name: '听清了，进入练习' }))
  expect(screen.getByRole('button', { name: '播放故事' })).toBeInTheDocument()
  expect(send).not.toHaveBeenCalled()
})
it('records only a choice made after the whole question and excludes an interrupted story', () => {
  const done = vi.fn()
  const { container } = render(<StoryRound id="A1" onDone={done} />)
  const play = (label: string) => {
    fireEvent.click(screen.getByRole('button', { name: label }))
    fireEvent.ended(container.querySelector('audio')!)
  }
  play('播放故事')
  expect(screen.queryByRole('button', { name: '选项一' })).toBeNull()
  play('播放问题和选项')
  fireEvent.click(screen.getByRole('button', { name: '跳过这道题' }))
  fireEvent.blur(window)
  expect(done).toHaveBeenCalledWith({
    storyId: 'A1',
    delivery: 'interrupted',
    finishedClips: ['A1', 'A1-1'],
    answers: [{ itemId: 'A1-1', choice: null }],
  })
})
it('retries a start failure and records the three completed question clips in order', async () => {
  const done = vi.fn()
  vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(Error('device'))
  const { container } = render(<StoryRound id="B2" onDone={done} />)
  fireEvent.click(screen.getByRole('button', { name: '播放故事' }))
  fireEvent.click(await screen.findByRole('button', { name: '重试播放' }))
  fireEvent.ended(container.querySelector('audio')!)
  for (const choice of ['三', '一', '二']) {
    fireEvent.click(screen.getByRole('button', { name: '播放问题和选项' }))
    fireEvent.ended(container.querySelector('audio')!)
    fireEvent.click(screen.getByRole('button', { name: '选项' + choice }))
  }
  await waitFor(() => expect(done).toHaveBeenCalledOnce())
  expect(done.mock.calls[0][0].finishedClips).toEqual(['B2', 'B2-1', 'B2-2', 'B2-3'])
})
