import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemorySpeedControlledTask, type MemorySpeedControlledResponse } from './MemorySpeedControlledTask'

afterEach(() => { cleanup(); vi.useRealTimers() })

describe('memory-speed whole assessment runner', () => {
  it('forwards only bounded participant self-check observations with the prepared token', async () => {
    const advance = vi.fn(async (): Promise<MemorySpeedControlledResponse> => ({
      status: 'PRECHECK', revision: 2,
      view: { checkToken: 'fixture-precheck', audio: [], checkClipAssetId: null, requireVisualCheck: true },
    }))
    render(<MemorySpeedControlledTask initialRevision={1} advance={advance} onLocked={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '开始或继续作答' }))
    expect(advance).toHaveBeenNthCalledWith(1, { type: 'prepare' }, 1)
    const start = await screen.findByRole('button', { name: '进入练习' })
    expect(start).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: '已确认屏幕内容清楚可辨' }))
    fireEvent.click(start)
    await waitFor(() => expect(advance).toHaveBeenNthCalledWith(2, { type: 'start', checkToken: 'fixture-precheck',
      selfCheck: { assetsReady: true, visualReady: true } }, 2))
  })

  it('pauses for the new instructions before the compound backward section', async () => {
    const advance = vi.fn<(_: unknown, __: number) => Promise<MemorySpeedControlledResponse>>()
    advance.mockResolvedValueOnce({ status: 'PRECHECK', revision: 0,
      view: { checkToken: 'fixture-precheck', audio: [], checkClipAssetId: null, requireVisualCheck: false } })
    advance.mockResolvedValueOnce({ status: 'ACTIVE', revision: 1, view: {
      taskId: 'T13', step: null, stepKey: 'fixture-backward-ready', sectionChanged: true,
      practiceFeedback: null, endReason: null, readyInMs: 0, remainingMs: null, assets: {},
    } })
    advance.mockResolvedValueOnce({ status: 'LOCKED', revision: 2, view: null })
    const locked = vi.fn(async () => {})
    render(<MemorySpeedControlledTask initialRevision={0} advance={advance} onLocked={locked} />)
    fireEvent.click(screen.getByRole('button', { name: '开始或继续作答' }))
    fireEvent.click(await screen.findByRole('button', { name: '进入练习' }))
    const next = await screen.findByRole('button', { name: '继续下一段' })
    expect(screen.getByText('听完后从最后一个数字开始，倒序输入。')).toBeInTheDocument()
    expect(advance).toHaveBeenCalledTimes(2)
    fireEvent.click(next)
    await waitFor(() => expect(advance).toHaveBeenNthCalledWith(3, { type: 'present' }, 1))
    expect(locked).toHaveBeenCalledTimes(1)
  })
})

it('waits for explicit delayed recall even when the countdown has elapsed', async () => {
  vi.useFakeTimers()
  const timing = { presentationMs: 2000, isiMs: 500, maskMs: null, pacingMs: null, fixedDurationMs: null, delayWindowMs: [1200000, 1800000] } as const
  const advance = vi.fn<(_: unknown, __: number) => Promise<MemorySpeedControlledResponse>>()
  advance.mockResolvedValueOnce({ status: 'PRECHECK', revision: 0,
    view: { checkToken: 'wait-precheck', audio: [], checkClipAssetId: null, requireVisualCheck: false } })
  advance.mockResolvedValueOnce({ status: 'ACTIVE', revision: 1, view: {
    taskId: 'T24', step: { stage: 'wait', taskId: 'T24', lane: 'formal', itemId: 'first-recall', mode: 'word-choice', timing },
    stepKey: 'wait-for-delayed', sectionChanged: false, delayedWait: true, practiceFeedback: null,
    endReason: null, readyInMs: 6000, remainingMs: null, assets: {},
  } })
  advance.mockResolvedValueOnce({ status: 'LOCKED', revision: 2, view: null })
  render(<MemorySpeedControlledTask initialRevision={0} advance={advance} onLocked={vi.fn()} />)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始或继续作答' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '进入练习' })) })
  const button = screen.getByRole('button', { name: '开始延迟回忆' })
  expect(button).toBeDisabled()
  act(() => vi.advanceTimersByTime(6000))
  expect(button).toBeEnabled()
  expect(advance).toHaveBeenCalledTimes(2)
  await act(async () => { fireEvent.click(button) })
  expect(advance).toHaveBeenNthCalledWith(3, { type: 'commit', command: { type: 'begin-delayed', itemId: 'first-recall' } }, 1)
})

it.each([
  ['T16', { span: 4 }, '请按原顺序回忆每串最后的 4 个数字。'],
  ['T18', { rule: 'intersection' as const }, '选择两张图里都出现的目标位置。'],
] as const)('shows the current %s block rule before issuing the first stimulus', async (taskId, rule, instruction) => {
  const timing = { presentationMs: null, isiMs: null, maskMs: null, pacingMs: null, fixedDurationMs: null, delayWindowMs: null }
  const advance = vi.fn<(_: unknown, __: number) => Promise<MemorySpeedControlledResponse>>()
  advance.mockResolvedValueOnce({ status: 'PRECHECK', revision: 0,
    view: { checkToken: 'instructions-precheck', audio: [], checkClipAssetId: null, requireVisualCheck: false } })
  advance.mockResolvedValueOnce({ status: 'ACTIVE', revision: 1, view: {
    taskId, step: { stage: 'wait', taskId, lane: 'practice', itemId: 'first-exposure', mode: 'fixture', timing, ...rule },
    stepKey: 'first-exposure', sectionChanged: false, beforeItem: true, practiceFeedback: null,
    endReason: null, readyInMs: 0, remainingMs: null, assets: {},
  } })
  advance.mockResolvedValueOnce({ status: 'LOCKED', revision: 2, view: null })
  render(<MemorySpeedControlledTask initialRevision={0} advance={advance} onLocked={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: '开始或继续作答' }))
  fireEvent.click(await screen.findByRole('button', { name: '进入练习' }))
  expect(await screen.findByText(instruction)).toBeInTheDocument()
  expect(advance).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: '开始练习' }))
  await waitFor(() => expect(advance).toHaveBeenNthCalledWith(3, { type: 'present' }, 1))
})
