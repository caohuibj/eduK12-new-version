import React from 'react'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { it, expect, afterEach, vi } from 'vitest'
import { Task } from '../Task'
import { material, movements } from '../protocol'
afterEach(cleanup)
const ctx = {
  testType: 'rotationadapt',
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
  expect(screen.getByRole('button', { name: '显示指向区' })).toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()
})
it('uses the same four targets across baseline, exposure and withdrawal', () => {
  const moves = movements('q', 0)
  expect(moves).toHaveLength(20)
  for (let i = 0; i < 20; i += 4) expect(new Set(moves.slice(i, i + 4).map((x) => x.angle)).size).toBe(4)
  expect(moves.filter((x) => x.rotation !== 0)).toHaveLength(12)
})
