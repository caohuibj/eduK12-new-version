import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { Task } from '../Task'
import { activity, material } from '../protocol'
const ctx = {
  testType: 'faceidentity',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  sessionId: 's',
  attemptNo: 1,
  randomSeed: 'sample',
  config: { totalTrials: 1, stimulusSetVersion: material },
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('waits until actual images decode and shows the task instructions', async () => {
  vi.stubGlobal(
    'Image',
    class {
      decode = () => Promise.resolve()
    },
  )
  render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={vi.fn()} />)
  expect(await screen.findByRole('button', { name: '开始练习' })).toBeInTheDocument()
})
it('blocks the task after an unavailable stimulus', async () => {
  vi.stubGlobal(
    'Image',
    class {
      decode = () => Promise.reject(Error('asset'))
    },
  )
  render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={vi.fn()} />)
  expect(await screen.findByRole('button', { name: '重试加载' })).toBeInTheDocument()
})
it('balances every combination and keeps practice and formal identities disjoint across all blocks', () => {
  for (const seed of ['p1', 'p2', 'p3']) {
    const used = new Set<string>()
    for (let block = 0; block < 3; block++) {
      const groups = new Set<string>(),
        task = activity(seed, block, false)
      let step = task.next()
      while (!step.done) {
        const ids = step.value.picture!.split('/'),
          people = ids.map((i) => i.split('-')[0]),
          views = ids.map((i) => i.split('-')[1])
        expect(views.filter((v) => v === 'front')).toHaveLength(1)
        for (const who of new Set(people)) {
          expect(Number(who.slice(1))).toBeGreaterThanOrEqual(4)
          expect(used.has(who)).toBe(false)
          used.add(who)
        }
        groups.add([people[0] === people[1], views.indexOf('front'), views.includes('left')].join('/'))
        step = task.next(people[0] === people[1] ? 'same' : 'different')
      }
      expect(groups.size).toBe(8)
    }
    expect(used.size).toBe(36)
  }
})
