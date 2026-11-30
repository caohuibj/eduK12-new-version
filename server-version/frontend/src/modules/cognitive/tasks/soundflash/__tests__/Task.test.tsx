import React from 'react'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { it, expect, afterEach, vi } from 'vitest'
import { Task } from '../Task'
import { material, conditions } from '../protocol'
afterEach(cleanup)
const ctx = {
  testType: 'soundflash',
  sessionId: 'synthetic',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  randomSeed: 's7',
  attemptNo: 1,
  config: { totalTrials: 1, stimulusSetVersion: material },
}
it('opens a separate practice trial without saving formal data', () => {
  const save = vi.fn()
  render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={save} />)
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  expect(screen.getByRole('button', { name: '试听提示音' })).toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()
})
it('balances all congruent, conflict and unimodal cells twice', () => {
  const pairs = conditions('q', 0).map((c) => c.flashes + '/' + c.beeps)
  expect(new Set(pairs).size).toBe(8)
  for (const p of pairs) expect(pairs.filter((x) => x === p)).toHaveLength(2)
})
