import React from 'react'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Task } from '../Task'
import { activity, material } from '../protocol'
afterEach(cleanup)
it('presents the speaker perspective, board and three sizes without submitting practice', () => {
  const send = vi.fn()
  render(
    <Task
      taskContext={{
        testType: 'referentialcommunication',
        engineVersion: '1.0.0',
        scoringVersion: '1.0.0',
        configVersion: '1.0.0',
        sessionId: 's',
        attemptNo: 1,
        randomSeed: 'shelf',
        config: { totalTrials: 2, stimulusSetVersion: material },
      }}
      trialIndex={0}
      onTrialComplete={send}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  expect(screen.getByRole('heading', { name: /同伴说/ })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /｜背板｜/ })).toHaveLength(2)
  expect(screen.getAllByRole('button', { name: /｜通格｜/ })).toHaveLength(4)
  expect(send).not.toHaveBeenCalled()
})
it('freezes counterbalanced conditions, decision positions and control stimuli', () => {
  const seen = new Set<string>()
  for (const seed of ['one', 'two', 'three'])
    for (let b = 0; b < 3; b++) {
      const flow = activity(seed, b, false),
        partitions = new Map<string, number>()
      let p = flow.next()
      while (!p.done) {
        const prompt = p.value
        const obj = prompt.title.slice(-2),
          large = prompt.title.includes('最大'),
          items = prompt.options!.filter((o) => o.label.endsWith('｜' + obj))
        expect(items.length).toBe(3)
        const order = (a: (typeof items)[number], x: (typeof items)[number]) =>
          (Number(a.label.split('｜')[2]) - Number(x.label.split('｜')[2])) * (large ? -1 : 1)
        const best = items.sort(order)[0],
          target = items.filter((i) => i.label.includes('｜通格｜')).sort(order)[0]
        seen.add(target.value)
        const group = [prompt.title.includes('同伴'), large, best.value !== target.value].join('/')
        partitions.set(group, (partitions.get(group) ?? 0) + 1)
        p = flow.next(target.value)
      }
      expect([...partitions.values()]).toEqual(Array(8).fill(1))
      expect(p.value.every((x) => x.correct && !x.intrusion)).toBe(true)
    }
  expect(seen.size).toBe(6)
})
