import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemorySpeedControlledTask, type MemorySpeedControlledResponse } from './MemorySpeedControlledTask'

afterEach(cleanup)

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
