import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ReasoningItemStage } from './ReasoningItemStage'
import type { ReasoningAssetResolver } from './types'

const asset: ReasoningAssetResolver = id => ({ src: '/example/' + id })

describe('ECAB reasoning item actions', () => {
  it('submits exactly the chosen assembly pieces without showing correctness', async () => {
    const onObserve = vi.fn().mockResolvedValue(true)
    render(<ReasoningItemStage item={{
      itemId: 'assembly', taskId: 'T06', prompt: '选择组成目标图形的部分。', selectCount: 2,
      target: [[0, 0], [0, 1], [1, 0], [1, 1]],
      parts: [
        { id: 'a', cells: [[0, 0], [0, 1]] }, { id: 'b', cells: [[0, 0], [0, 1], [0, 2]] },
        { id: 'c', cells: [[0, 0], [0, 1]] }, { id: 'd', cells: [[0, 0], [1, 0], [0, 1]] },
      ],
    }} assessorMode="SELF" resolveAsset={asset} onObserve={onObserve} />)
    const confirm = screen.getByRole('button', { name: '记录答案' })
    const parts = screen.getAllByRole('checkbox')
    fireEvent.click(parts[0])
    expect(confirm).toBeDisabled()
    fireEvent.click(parts[2])
    expect(parts[1]).toBeDisabled()
    fireEvent.click(confirm)
    expect(await screen.findByRole('status')).toHaveTextContent('已记录')
    expect(onObserve).toHaveBeenCalledOnce()
    expect(onObserve).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'assembly', status: 'ANSWER', answer: ['a', 'c'] }))
    expect(screen.queryByText(/正确|错误/)).not.toBeInTheDocument()
  })

  it('records rotated and moved tiles with undo without requiring a completed square', async () => {
    const onObserve = vi.fn().mockResolvedValue(true)
    render(<ReasoningItemStage item={{
      itemId: 'construct', taskId: 'T05', prompt: '拼出目标图案。', size: 2, targetAssetId: 'example-target',
      tiles: [{ id: 'triangle', assetId: 'triangle' }],
    }} assessorMode="SELF" resolveAsset={asset} onObserve={onObserve} />)
    fireEvent.click(screen.getByRole('button', { name: '将图块 1 放入当前格' }))
    fireEvent.click(screen.getByRole('button', { name: '旋转 90 度' }))
    fireEvent.click(screen.getByRole('button', { name: '移动图块' }))
    fireEvent.click(screen.getByRole('button', { name: '第 2 格，空白' }))
    fireEvent.click(screen.getByRole('button', { name: '撤销' }))
    fireEvent.click(screen.getByRole('button', { name: '记录答案' }))
    await waitFor(() => expect(onObserve).toHaveBeenCalledWith(expect.objectContaining({
      itemId: 'construct', status: 'ANSWER', answer: [{ tileId: 'triangle', turns: 1 }, null, null, null],
      construction: { moves: 2, undos: 1 },
    })))
  })

  it('keeps row order after picking the second row first', async () => {
    const onObserve = vi.fn().mockResolvedValue(true)
    render(<ReasoningItemStage item={{
      itemId: 'figural', taskId: 'T09', prompt: '每行选择一个。',
      rows: [[{ id: 'a', assetId: 'a' }, { id: 'b', assetId: 'b' }], [{ id: 'c', assetId: 'c' }, { id: 'd', assetId: 'd' }]],
    }} assessorMode="SELF" resolveAsset={asset} onObserve={onObserve} />)
    fireEvent.click(within(screen.getByRole('group', { name: '第 2 行' })).getByRole('radio', { name: '图形 2' }))
    expect(screen.getByRole('button', { name: '记录答案' })).toBeDisabled()
    fireEvent.click(within(screen.getByRole('group', { name: '第 1 行' })).getByRole('radio', { name: '图形 1' }))
    fireEvent.click(screen.getByRole('button', { name: '记录答案' }))
    await waitFor(() => expect(onObserve).toHaveBeenCalledWith(expect.objectContaining({
      itemId: 'figural', status: 'ANSWER', answer: ['a', 'd'],
    })))
  })

  it('retries the exact original examiner observation after an unconfirmed response', async () => {
    const onObserve = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    render(<ReasoningItemStage item={{ itemId: 'verbal', taskId: 'T01', prompt: '两件事哪里相似？' }}
      assessorMode="EXAMINER" resolveAsset={asset} onObserve={onObserve} />)
    fireEvent.change(screen.getByRole('textbox', { name: '原样记录口头回答' }), { target: { value: '它们都能帮助计划。' } })
    fireEvent.click(screen.getByRole('button', { name: '记录一次中性提示' }))
    fireEvent.click(screen.getByRole('button', { name: '记录答案' }))
    fireEvent.click(await screen.findByRole('button', { name: '重试记录' }))
    expect(await screen.findByRole('status')).toHaveTextContent('已记录')
    expect(onObserve.mock.calls[1][0]).toEqual(onObserve.mock.calls[0][0])
    expect(onObserve.mock.calls[0][0]).toMatchObject({ answer: '它们都能帮助计划。', repeated: true })
  })

  it('exposes oral arithmetic response only after playback and allows one examiner repeat', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const onObserve = vi.fn().mockResolvedValue(true)
    const onAudioEvent = vi.fn().mockResolvedValue(true)
    try {
      const { container } = render(<ReasoningItemStage item={{
        itemId: 'arithmetic', taskId: 'T10', audioAssetId: 'numeric-audio', softTimeSeconds: 45,
      }} assessorMode="EXAMINER" resolveAsset={asset} onAudioEvent={onAudioEvent} onObserve={onObserve} />)
      const sound = container.querySelector('audio')!
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '播放听觉题' }))
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      fireEvent.ended(sound)
      expect(await screen.findByRole('textbox', { name: '口头作答记录' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '完整复述一次' }))
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      fireEvent.ended(sound)
      await screen.findByRole('textbox', { name: '口头作答记录' })
      expect(screen.getByRole('button', { name: '完整复述一次' })).toBeDisabled()
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '0.5 张' } })
      fireEvent.click(screen.getByRole('button', { name: '记录答案' }))
      await waitFor(() => expect(onObserve).toHaveBeenCalledWith(expect.objectContaining({
        itemId: 'arithmetic', status: 'ANSWER', answer: '0.5 张', repeated: true,
      })))
      expect(play).toHaveBeenCalledTimes(2)
      expect(onAudioEvent.mock.calls).toEqual([
        ['audio-start', 'arithmetic'], ['audio-end', 'arithmetic'],
        ['audio-start', 'arithmetic'], ['audio-end', 'arithmetic'],
      ])
    } finally {
      play.mockRestore()
    }
  })

  it('records unavailable material as a technical omission', async () => {
    const onObserve = vi.fn().mockResolvedValue(true)
    render(<ReasoningItemStage item={{
      itemId: 'unavailable', taskId: 'T07', prompt: '找出缺失的图形。', matrixAssetId: 'missing', options: [],
    }} assessorMode="SELF" resolveAsset={assetId => assetId === 'missing' ? undefined : asset(assetId)} onObserve={onObserve} />)
    expect(screen.getByRole('button', { name: '记录答案' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '记录技术中断' }))
    await waitFor(() => expect(onObserve).toHaveBeenCalledWith(expect.objectContaining({
      itemId: 'unavailable', status: 'MISSING', reason: 'TECHNICAL_INTERRUPTION',
    })))
  })
})
