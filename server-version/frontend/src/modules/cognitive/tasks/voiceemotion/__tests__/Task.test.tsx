import React from 'react'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { Task } from '../Task'
import { activity, material } from '../protocol'
import clips from '../clips.json'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
it('begins with an audio practice and does not reveal response labels while playing', () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  render(
    <Task
      taskContext={{
        testType: 'voiceemotion',
        engineVersion: '1.0.0',
        scoringVersion: '1.0.0',
        configVersion: '1.0.0',
        sessionId: 's',
        attemptNo: 1,
        randomSeed: 'p',
        config: { totalTrials: 1, stimulusSetVersion: material },
      }}
      trialIndex={0}
      onTrialComplete={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  fireEvent.click(screen.getByRole('button', { name: '播放语音' }))
  expect(screen.queryByRole('button', { name: '愉快' })).toBeNull()
})
it('balances every voice and mood per block and separates practice and formal recordings', () => {
  const used = new Set<string>()
  for (let block = 0; block < 3; block++) {
    const task = activity('frozen', block, false)
    let step = task.next()
    const crossed = new Set<string>()
    while (!step.done) {
      if (step.value.clip) {
        const id = step.value.clip.id,
          clip = clips.find((c) => c.id === id)!
        expect(used.has(id)).toBe(false)
        expect(clip.sentence).toBeGreaterThan(1)
        used.add(id)
        crossed.add(clip.intended + clip.profile)
        step = task.next('heard')
      } else step = task.next('calm')
    }
    expect(crossed.size).toBe(8)
  }
})
