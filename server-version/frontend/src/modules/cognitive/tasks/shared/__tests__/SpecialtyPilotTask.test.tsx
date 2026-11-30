import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SpecialtyPilotTask } from '../SpecialtyPilotTask'
import type { LearningStepResponse } from '../LearningExperimentTask'

const active = (view: LearningStepResponse['view']): LearningStepResponse => ({ status: 'ACTIVE', revision: 1, view })
const locked: LearningStepResponse = { status: 'LOCKED', revision: 2, view: null }

describe('School specialty measurement flow', () => {
  it('renders evidence as group means and confirms a canonical choice once', async () => {
    const advance = vi.fn().mockResolvedValueOnce(active({ kind: 'scienceItem', index: 1, total: 24, timeLeftMs: 60_000,
      item: { id: 'synthetic-evidence', stem: '根据本次合成分组选择描述。', stage: 'EVIDENCE',
        stimulus: { factor: '类型', means: [5, 8], n: [10, 10] },
        options: [{ id: 'A', value: '本次第二组均值较大' }, { id: 'B', value: '还需要更多信息' }] } }))
      .mockResolvedValueOnce(locked)
    const onLocked = vi.fn(async () => {})
    render(<SpecialtyPilotTask task="G06" initialRevision={0} advance={advance} onLocked={onLocked} />)
    fireEvent.click(screen.getByRole('button', { name: '查看本次环节' }))
    expect(await screen.findByRole('table', { name: '本次实验数据' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /本次第二组均值较大/ }))
    expect(advance).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '确认选项' }))
    await waitFor(() => expect(onLocked).toHaveBeenCalledOnce())
    expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'answer',
      itemId: 'synthetic-evidence', choice: 'A' } }, 1)
  })

  it('shows a delay-only screen without teaching or hints', async () => {
    const advance = vi.fn().mockResolvedValue(active({ kind: 'dynamicObjective', stage: 'DELAY',
      domain: 'N', index: 1, total: 6, timeLeftMs: 60_000,
      item: { id: 'synthetic-delay', stem: '合成续访题', domain: 'N', representation: 'clock7',
        input: [1, 2], applications: 1, options: [{ id: 'A', value: 2 }, { id: 'B', value: 4 }] } }))
    render(<SpecialtyPilotTask task="G04" initialRevision={0} advance={advance} onLocked={async () => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '查看本次环节' }))
    expect(await screen.findByText('延迟回访 1 / 6')).toBeInTheDocument()
    expect(screen.getByLabelText('数字钟')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /提示|示范/ })).not.toBeInTheDocument()
  })

  it('requires a nonempty artifact and writes the confirmed open response', async () => {
    const advance = vi.fn().mockResolvedValueOnce(active({ kind: 'workItem', index: 1, total: 6, timeLeftMs: 360_000,
      item: { task: 'G05', id: 'synthetic-artifact', stage: 'FORMAL', stem: '合成推理说明', stimulus: { maxChars: 1500 } } }))
      .mockResolvedValueOnce(locked)
    render(<SpecialtyPilotTask task="G05" initialRevision={0} advance={advance} onLocked={async () => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '查看本次环节' }))
    const submit = await screen.findByRole('button', { name: '确认并锁定作品' })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: /作答文本/ }), { target: { value: '这是合成验证文本。' } })
    fireEvent.click(submit)
    await waitFor(() => expect(advance).toHaveBeenCalledTimes(2))
    expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'submitWork',
      itemId: 'synthetic-artifact', response: { text: '这是合成验证文本。' } } }, 1)
  })
  it('records H01 uncertainty as a skip in an independent education screen', async () => {
    const advance = vi.fn().mockResolvedValueOnce(active({ kind: 'emotionItem', index: 1, total: 12,
      timeLeftMs: 60_000, practice: false, item: { id: 'synthetic-emotion', question: '本次能根据什么判断？',
        scene: '一段合成校园文字。', options: [{ id: 'A', value: '文字线索' }, { id: 'B', value: '还需要信息' }] } }))
      .mockResolvedValueOnce(locked)
    render(<SpecialtyPilotTask task="H01" initialRevision={0} advance={advance} onLocked={async () => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '查看本次环节' }))
    expect(await screen.findByText('一段合成校园文字。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '情境不清楚，跳过' }))
    await waitFor(() => expect(advance).toHaveBeenCalledTimes(2))
    expect(advance).toHaveBeenLastCalledWith({ type: 'commit', command: { kind: 'ambiguous' } }, 1)
    expect(screen.queryByRole('button', { name: /发送联系请求/ })).toBeNull()
  })
})
