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
  testType: 'dynamicworld',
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
      '先用两个旋钮探索水池。有些影响隔一刻才出现。记录你发现的关系，然后从相同起点用有限次数达到目标。',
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
