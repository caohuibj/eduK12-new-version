import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { Task } from '../Task'
import { material } from '../protocol'
import { icons } from '../protocol'
const ctx = {
  testType: 'rapidnaming',
  engineVersion: '1.0.0',
  scoringVersion: '1.0.0',
  configVersion: '1.0.0',
  sessionId: 'synthetic',
  attemptNo: 1,
  randomSeed: 'synthetic',
  config: { totalTrials: 1, stimulusSetVersion: material },
}
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
it('requires the school examiner delivery context', () => {
  render(<Task taskContext={ctx} trialIndex={0} onTrialComplete={vi.fn()} />)
  expect(screen.getByRole('alert')).toHaveTextContent('主试')
})
it('collects an independent practice response without submitting it', () => {
  vi.useFakeTimers()
  const saved = vi.fn()
  render(
    <Task
      taskContext={{ ...ctx, examinerAdministration: 'TEACHER_OBSERVED_STUDENT' }}
      trialIndex={0}
      onTrialComplete={saved}
    />,
  )
  click('开始练习')
  for (const [, label] of icons) {
    expect(screen.queryByText('主试核对用名「' + label + '」')).not.toBeInTheDocument()
    click('学生已作答，核对图名')
    expect(screen.getByText('主试核对用名「' + label + '」')).toBeInTheDocument()
    click('独立认出，继续')
  }
  click('显示图版并计时')
  act(() => vi.advanceTimersByTime(3000))
  click('最后一个图名已说完')
  expect(screen.getAllByRole('combobox')).toHaveLength(10)
  fireEvent.click(screen.getByRole('checkbox'))
  click('确认本页记录')
  expect(screen.getByRole('button', { name: '准备正式测验' })).toBeInTheDocument()
  expect(saved).not.toHaveBeenCalled()
})
