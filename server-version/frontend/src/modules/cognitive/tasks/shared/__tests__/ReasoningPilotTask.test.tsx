import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ReasoningPilotTask } from '../ReasoningPilotTask'
import type { LearningStepResponse } from '../LearningExperimentTask'
import type { ReasoningItem } from '../reasoning-types'

const actors = ['甲', '乙', '丙', '丁']
const logic: ReasoningItem = {
  task: 'G02', id: 'test-logic', title: '选择满足条件的顺序', stage: 'PRACTICE', timeLimitMs: 90_000,
  actors, constraints: [{ type: 'immediateBefore', x: '甲', y: '乙' }],
  options: [{ id: 'A', value: actors }, { id: 'B', value: [...actors].reverse() }],
}
const rotation: ReasoningItem = {
  task: 'G03', id: 'test-cube', title: '比较固定视图', stage: 'PRACTICE', timeLimitMs: 90_000,
  axis: 'Y', quarterTurnsCCWRightHand: 3, voxels: [[0, 0, 0], [1, 0, 0], [0, 0, 1]],
  options: [{ id: 'A', value: [[0, 0, 0], [0, 1, 0], [0, 0, 1]] }, { id: 'B', value: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }],
}
const reply = (item: ReasoningItem): LearningStepResponse => ({ revision: 1, status: 'ACTIVE', view: {
  phase: 'reasoningItem', item, practice: true, index: 1, total: 4, timeLeftMs: 90_000,
} })

describe('S3 School reasoning task', () => {
  it('supports keyboard-accessible rearranging, choice revision and a single canonical confirmation', async () => {
    const advance = vi.fn().mockResolvedValueOnce(reply(logic)).mockResolvedValueOnce({ revision: 2, status: 'LOCKED', view: null })
    const onLocked = vi.fn(async () => {})
    render(<ReasoningPilotTask task="G02" initialRevision={0} advance={advance} onLocked={onLocked} />)
    fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
    expect(await screen.findByText('甲紧挨着乙且在左边')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '甲向右移' }))
    const controls = screen.getAllByRole('button', { name: /向左移/ })
    expect(controls[0]).toHaveAccessibleName('乙向左移')
    fireEvent.click(screen.getByRole('radio', { name: '选项 A' }))
    fireEvent.click(screen.getByRole('radio', { name: '选项 B' }))
    expect(advance).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '确认选项' }))
    await waitFor(() => expect(onLocked).toHaveBeenCalledOnce())
    expect(advance.mock.calls[1]).toEqual([{ type: 'commit', command: { kind: 'answer', itemId: 'test-logic', choice: 'B' } }, 1])
  })

  it('maintains fixed views when adding an orthographic view and hides stimulus upon losing focus', async () => {
    const advance = vi.fn().mockResolvedValueOnce(reply(rotation)).mockResolvedValueOnce({ revision: 2, status: 'ACTIVE',
      view: { phase: 'reasoningControl', step: 'paused', practiceCount: 4, answered: 1, total: 12, practiceFeedback: null } })
    render(<ReasoningPilotTask task="G03" initialRevision={0} advance={advance} onLocked={async () => {}} />)
    expect(screen.getByRole('button', { name: '绕 Z 轴旋转' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
    expect(await screen.findByText(/逆时针旋转 270°/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '俯视图' }))
    expect(screen.getByRole('img', { name: '原图，固定立体图' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '原图，俯视图' })).toBeInTheDocument()
    fireEvent.blur(window)
    expect(screen.queryByRole('img', { name: '原图，固定立体图' })).toBeNull()
    expect(await screen.findByRole('button', { name: '继续正式作答' })).toBeInTheDocument()
    expect(advance.mock.calls[1]).toEqual([{ type: 'commit', command: { kind: 'focusLoss' } }, 1])
  })
})
