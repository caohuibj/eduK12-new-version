import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MatrixControlledTask } from './MatrixControlledTask'
import type { MatrixParticipantStepProps } from './MatrixParticipantStep'
import type { MatrixComponent, MatrixParticipantItem } from './types'

vi.mock('./MatrixParticipantStep', () => ({
  MatrixParticipantStep: ({ item, onConstructionEvent, onSubmit }: MatrixParticipantStepProps) => {
    const component: MatrixComponent = { shapeId: 'arrow', orientation: 0, position: 4, size: 2, texture: 'outline' }
    function submitAfterEdits(count: number) {
      for (let sequence = 1; sequence <= count; sequence++) {
        onConstructionEvent?.(sequence % 2 === 1
          ? { operation: 'ADD', itemId: item.itemId, sequence, component }
          : { operation: 'DELETE', itemId: item.itemId, sequence, position: component.position })
      }
      void onSubmit({ itemId: item.itemId, finalComponents: count % 2 === 1 ? [component] : [] })
    }
    return <>
      <button type="button" onClick={() => submitAfterEdits(3)}>提交三次编辑</button>
      <button type="button" onClick={() => submitAfterEdits(257)}>提交超限编辑</button>
    </>
  },
}))

const item: MatrixParticipantItem = {
  itemId: 'formal-r02-item', mode: 'construction', stage: 'FORMAL', gridSize: 2, cells: [],
  tools: { shapeTemplates: [], sizes: [], textures: [], maxComponents: 6 },
}
const current = {
  revision: 1, status: 'ACTIVE' as const,
  view: { phase: 'formal' as const, position: 0, count: 1, item, endReason: null, practiceFeedback: null },
}

describe('controlled matrix construction trace', () => {
  it.each([
    { label: '提交三次编辑', tracked: 3 },
    { label: '提交超限编辑', tracked: 0 },
  ])('submits the answer when recording $label', async ({ label, tracked }) => {
    const advance = vi.fn().mockResolvedValueOnce(current).mockResolvedValueOnce({ revision: 2, status: 'LOCKED', view: null })
    const onLocked = vi.fn().mockResolvedValue(undefined)
    render(<MatrixControlledTask initialRevision={0} advance={advance} onLocked={onLocked} />)
    fireEvent.click(screen.getByRole('button', { name: '开始或继续作答' }))
    fireEvent.click(await screen.findByRole('button', { name: label }))
    await waitFor(() => expect(onLocked).toHaveBeenCalledTimes(1))
    const [action, revision] = advance.mock.calls[1]
    expect(revision).toBe(1)
    expect(action.command.answer).toMatchObject({ itemId: item.itemId, finalComponents: [{ position: 4, shapeId: 'arrow' }] })
    if (tracked) expect(action.command.constructionEvents).toHaveLength(tracked)
    else expect(action.command).not.toHaveProperty('constructionEvents')
  })
})
