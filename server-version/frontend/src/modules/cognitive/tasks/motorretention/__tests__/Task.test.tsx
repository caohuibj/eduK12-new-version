import React from 'react'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { it, expect, afterEach, vi } from 'vitest'
import { Task } from '../Task'
import { material } from '../protocol'
afterEach(cleanup)
const ctx = {
  testType: 'motorretention',
  sessionId: 'synthetic',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  randomSeed: 's7',
  attemptNo: 1,
  motorVisitClock: true as const,
  config: { totalTrials: 2, boutsPerVisit: 4, stimulusSetVersion: material },
}
it('opens a separate practice trial without saving formal data', () => {
  const save = vi.fn()
  render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={save} />)
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  expect(screen.getByRole('button', { name: '显示序列并开始' })).toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()
})
it('requires an authenticated standalone session clock', () => {
  render(<Task taskContext={{ ...ctx, motorVisitClock: undefined }} trialIndex={0} onTrialComplete={vi.fn()} />)
  expect(screen.getByRole('alert')).toHaveTextContent('原学生账号')
})
