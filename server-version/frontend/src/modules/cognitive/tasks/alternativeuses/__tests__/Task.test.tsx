import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { Task } from '../Task'
import { workMaterial } from '../../shared/school-performance/work-bank'
const material = workMaterial('alternativeuses')

const ctx = {
  testType: 'alternativeuses',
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
  click('呈现材料并开始')

  fireEvent.change(screen.getByLabelText('去标识作品原文'), { target: { value: '仅供测试的独立作品' } })
  act(() => vi.advanceTimersByTime(20000))
  click('录入两份评分')
  const complete = (id: string) => {
    fireEvent.change(screen.getByLabelText('评分人代码'), { target: { value: id } })
    fireEvent.change(screen.getByLabelText('想法判定'), { target: { value: 'off_topic' } })
  }
  complete('QA-A')
  click('锁定第一份评分')
  expect(screen.getByLabelText('评分人代码')).toHaveValue('')
  complete('QA-A')
  click('确认第二份评分')
  expect(screen.getByRole('alert')).toHaveTextContent('两个代码应不同')
  complete('QA-B')
  click('确认第二份评分')
  expect(screen.getByRole('button', { name: '准备正式测验' })).toBeInTheDocument()
  expect(saved).not.toHaveBeenCalled()
})
