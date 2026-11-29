import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { Task } from '../Task'
import { material, activity } from '../protocol'
const ctx = {
  sessionId: 's',
  configVersion: '1.0.0',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  attemptNo: 1,
  testType: 'selectiverestudy',
  randomSeed: 'test',
  config: { totalTrials: 1, stimulusSetVersion: material },
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('opens the exact task, instructions and local practice', () => {
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) =>
    setTimeout(() => fn(performance.now()), 0),
  )
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  const append = vi.fn()
  render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={append} />)
  expect(
    screen.getByText(
      '两轮分别学习新词对、先回忆、重学、再回忆。自选轮每个时段选一项，指定轮按系统给定的项目重学。',
    ),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  const step = activity('test/practice/0', 0, true).next()
  if (step.done) throw Error('missing practice')
  expect(screen.getByRole('heading', { name: step.value.title })).toBeInTheDocument()
  expect(append).not.toHaveBeenCalled()
})
it('rejects a different material version', () => {
  render(
    <Task
      taskContext={{ ...ctx, config: { totalTrials: 1, stimulusSetVersion: 'unknown' } }}
      trialIndex={0}
      onTrialComplete={vi.fn()}
    />,
  )
  expect(screen.getByRole('alert')).toBeInTheDocument()
})
