import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MatrixParticipantStep } from './MatrixParticipantStep'
import type { MatrixParticipantItem } from './types'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><path d="M 0,0 L 1,1"/></svg>'
const art = (label: string) => ({ label, svg })
const base = {
  itemId: 'MATRIX-1',
  stage: 'FORMAL' as const,
  gridSize: 2 as const,
  cells: [art('圆形'), art('方形'), art('三角形'), null],
}
const choice: MatrixParticipantItem = {
  ...base,
  mode: 'choice',
  options: [{ ...art('选项图一'), optionId: 'opaque-1' }, { ...art('选项图二'), optionId: 'opaque-2' }],
}
const construction: MatrixParticipantItem = {
  ...base,
  mode: 'construction',
  tools: {
    shapeTemplates: [
      { shapeId: 'circle', label: '圆形', path: 'M 0,0 L 1,1', rotatable: false },
      { shapeId: 'arrow', label: '箭头', path: 'M 0,0 L 1,1', rotatable: true },
    ],
    sizes: [{ size: 2, scale: 0.82, label: '中' }],
    textures: [{ texture: 'outline', label: '空心' }],
    maxComponents: 6,
  },
}

describe('matrix participant step', () => {
  it('submits only the chosen stable option and clears it upon advancing', () => {
    const onSubmit = vi.fn()
    const onSkip = vi.fn()
    const args = { index: 1, total: 2, onSubmit, onSkip }
    const { rerender } = render(<MatrixParticipantStep item={choice} {...args} />)
    expect(screen.getByRole('group', { name: '2 行 2 列矩阵' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '三角形' }).getAttribute('src')).toContain('data:image/svg+xml;')
    expect((screen.getByRole('button', { name: '确认选项' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: /选项图二/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认选项' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ itemId: choice.itemId, optionId: 'opaque-2' })
    rerender(<MatrixParticipantStep {...args} index={2} item={{ ...choice, itemId: 'MATRIX-2' }} />)
    expect((screen.getByRole('radio', { name: /选项图二/ }) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '跳过本题' }))
    expect(onSkip).toHaveBeenCalledTimes(1)
  })

  it('keeps the required practice attempts in the practice workflow', () => {
    render(<MatrixParticipantStep item={{ ...choice, stage: 'PRACTICE' }} index={1} total={3}
      onSubmit={vi.fn()} onSkip={vi.fn()} onStop={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '跳过本题' })).toBeNull()
    expect(screen.getByRole('button', { name: '结束作答' })).toBeTruthy()
  })

  it('constructs, rotates, deletes and undoes with explicit controls and reports editing order separately', () => {
    const onSubmit = vi.fn()
    const onConstructionEvent = vi.fn()
    render(<MatrixParticipantStep item={construction} index={1} total={1} onSubmit={onSubmit} onSkip={vi.fn()}
      onConstructionEvent={onConstructionEvent} />)
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('combobox', { name: '形状' }), { target: { value: 'arrow' } })
    fireEvent.click(screen.getByRole('button', { name: '第 1 行第 1 列，空白' }))
    fireEvent.click(screen.getByRole('button', { name: '放置组件' }))
    fireEvent.click(screen.getByRole('button', { name: '旋转 90°' }))
    fireEvent.click(screen.getByRole('button', { name: '删除组件' }))
    fireEvent.click(screen.getByRole('button', { name: '撤销' }))
    expect(screen.getByRole('button', { name: '第 1 行第 1 列，中空心箭头右转' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '确认图形' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      itemId: construction.itemId,
      finalComponents: [{ shapeId: 'arrow', position: 0, orientation: 90, size: 2, texture: 'outline' }],
    })
    expect(onConstructionEvent.mock.calls.map(([event]) => [event.operation, event.sequence])).toEqual([
      ['ADD', 1], ['ROTATE', 2], ['DELETE', 3], ['UNDO', 4],
    ])
  })
})
