import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LearningExperimentTask, type LearningStepResponse } from '../LearningExperimentTask'

describe('School cognitive learning task', () => {
  it('sends answers only after confirmation and uses the existing whole-unit completion callback', async () => {
    const reply = vi.fn<(...args: any[]) => Promise<LearningStepResponse>>()
      .mockResolvedValueOnce({ revision: 1, status: 'ACTIVE', view: { phase: 'calibration',
        stimulus: { id: 'synthetic-math', stem: '2 + 3', options: [{ id: 'A', value: 3 }, { id: 'B', value: 5 }] },
        hint: null, timeoutMs: 20000 } })
      .mockResolvedValueOnce({ revision: 2, status: 'LOCKED', view: null })
    const onLocked = vi.fn(async () => {})
    render(<LearningExperimentTask task="M01" initialRevision={0} advance={reply} onLocked={onLocked} />)
    fireEvent.click(screen.getByRole('button', { name: '查看示范' }))
    fireEvent.click(await screen.findByRole('button', { name: '3' }))
    fireEvent.click(screen.getByRole('button', { name: '5' }))
    expect(reply).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '确认' }))
    await waitFor(() => expect(onLocked).toHaveBeenCalledOnce())
    expect(reply.mock.calls[1]).toEqual([{ type: 'commit', command: { kind: 'answer', option: 'B' } }, 1])
  })

  it('keeps an M04 reveal inside the feedback screen and removes it when restudy starts', async () => {
    const reply = vi.fn<(...args: any[]) => Promise<LearningStepResponse>>()
      .mockResolvedValueOnce({ revision: 2, status: 'ACTIVE', view: { phase: 'restudyFeedback', practice: true, condition: 'selected',
        studyCount: 2, rows: [{ id: 'x', cue: 'K2', status: 'incorrect' }, { id: 'y', cue: 'R4', status: 'correct' }] } })
      .mockResolvedValueOnce({ revision: 3, status: 'ACTIVE', view: { phase: 'restudyAnswerDetail', itemId: 'x', cue: 'K2',
        selectedText: '虚构选择', correctText: '虚构正解' } })
      .mockResolvedValueOnce({ revision: 4, status: 'ACTIVE', view: null })
      .mockResolvedValueOnce({ revision: 5, status: 'ACTIVE', view: { phase: 'study', practice: true,
        stimulus: { id: 'y', cue: 'R4', word: '虚构配对', durationMs: 4000 } } })
    render(<LearningExperimentTask task="M04" initialRevision={1} advance={reply} onLocked={async () => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
    const items = await screen.findByRole('list', { name: '前测项目' })
    expect(screen.queryByText(/虚构正解/)).toBeNull()
    fireEvent.click(within(items).getByRole('checkbox', { name: '选 R4 重学' }))
    fireEvent.click(within(items).getByRole('button', { name: '查看 K2 的答案' }))
    await screen.findByText(/虚构正解/)
    fireEvent.click(within(items).getByRole('checkbox', { name: '选 K2 重学' }))
    fireEvent.click(screen.getByRole('button', { name: '开始重学' }))
    await screen.findByRole('heading', { name: '学习配对' })
    expect(screen.queryByText(/虚构正解/)).toBeNull()
    expect(screen.queryByRole('button', { name: '查看 K2 的答案' })).toBeNull()
    expect(reply.mock.calls[2]).toEqual([{ type: 'commit', command: { kind: 'restudy', items: ['y', 'x'] } }, 3])
  })
})
