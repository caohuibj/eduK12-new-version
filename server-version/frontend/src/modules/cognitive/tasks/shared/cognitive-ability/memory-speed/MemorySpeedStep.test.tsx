import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemorySpeedStep, type MemorySpeedStepView } from './MemorySpeedStep'

const timing = { presentationMs: null, isiMs: null, maskMs: null, pacingMs: null, fixedDurationMs: null, delayWindowMs: null }
const resolveAsset = (id: string) => ({ kind: 'text' as const, text: id })
const base = { lane: 'formal' as const, itemId: 'fixture-item', timing }

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('memory and speed controlled steps', () => {
  it('captures a partial ordered response once and keeps repeated digits', () => {
    const action = vi.fn()
    const view = { ...base, taskId: 'T14', mode: 'auditory-keyboard', stage: 'respond',
      kind: 'digit-sequence', responseLimit: 4 } satisfies MemorySpeedStepView
    render(<MemorySpeedStep view={view} checkpointKey="a" resolveAsset={resolveAsset} onAction={action} />)
    fireEvent.click(screen.getByRole('button', { name: '8' }))
    fireEvent.click(screen.getByRole('button', { name: '8' }))
    const submit = screen.getByRole('button', { name: '提交答案' })
    fireEvent.click(submit)
    fireEvent.click(submit)
    expect(action).toHaveBeenCalledExactlyOnceWith({ type: 'response', itemId: base.itemId,
      response: { kind: 'digit-sequence', values: [8, 8] } })
  })

  it('never replays an audio clip after reporting an interruption', () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    const play = vi.fn(() => cancel)
    const action = vi.fn()
    const view = { ...base, taskId: 'T12', mode: 'auditory-keyboard', stage: 'present', media: 'audio',
      assetId: 'approved-audio', durationMs: 550 } satisfies MemorySpeedStepView
    const component = render(<MemorySpeedStep view={view} checkpointKey="b" resolveAsset={resolveAsset} audioPlayer={{ play }} onAction={action} />)
    act(() => vi.runOnlyPendingTimers())
    fireEvent.blur(window)
    component.rerender(<MemorySpeedStep view={view} checkpointKey="b" resolveAsset={resolveAsset} audioPlayer={{ play }} onAction={action} />)
    act(() => vi.runOnlyPendingTimers())
    expect(play).toHaveBeenCalledTimes(1)
    expect(action).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '重播' })).not.toBeInTheDocument()
  })

  it('labels a controlled delayed association wait without revealing a cue', () => {
    const view = { ...base, taskId: 'T24', mode: 'word-choice', stage: 'wait' } satisfies MemorySpeedStepView
    render(<MemorySpeedStep view={view} checkpointKey="c" resolveAsset={resolveAsset} onAction={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('请等待下一步')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('keeps oral recording controls behind the authorized examiner context', () => {
    const view = { ...base, taskId: 'T12', mode: 'auditory-examiner', stage: 'respond',
      kind: 'digit-sequence', responseLimit: 2 } satisfies MemorySpeedStepView
    render(<MemorySpeedStep view={view} checkpointKey="d" resolveAsset={resolveAsset} onAction={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('等待主试记录')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('saves the last cancellation selection before signaling the locked deadline', () => {
    vi.useFakeTimers()
    const action = vi.fn()
    const view = { ...base, timing: { ...timing, fixedDurationMs: 60_000 }, taskId: 'T21', mode: 'touch-cancellation',
      stage: 'respond', kind: 'cancellation', columns: 2, cells: ['1', '2', '3', '4'], targets: ['1'] } satisfies MemorySpeedStepView
    render(<MemorySpeedStep view={view} checkpointKey="e" resolveAsset={resolveAsset} onAction={action} remainingAtRenderMs={2000} />)
    fireEvent.click(screen.getByRole('button', { name: '第 1 格' }))
    act(() => vi.advanceTimersByTime(1650))
    expect(action).toHaveBeenNthCalledWith(1, { type: 'response', itemId: base.itemId, response: { kind: 'cancellation', selected: [0] } })
    act(() => vi.advanceTimersByTime(350))
    expect(action).toHaveBeenNthCalledWith(2, { type: 'deadline', itemId: base.itemId })
  })
})

it('starts T24 study timing only after both parts of the current pair are ready', () => {
  vi.useFakeTimers()
  const action = vi.fn()
  const view = { ...base, timing: { ...timing, presentationMs: 2000 }, taskId: 'T24', mode: 'word-choice',
    stage: 'present', cue: 'fixture-cue', sampleAsset: 'fixture-meaning', phase: 'training-1' } satisfies MemorySpeedStepView
  render(<MemorySpeedStep view={view} checkpointKey="pair" onAction={action}
    resolveAsset={id => ({ kind: 'image', url: '/fixture/' + id, label: id })} />)
  const cue = screen.getByAltText('fixture-cue')
  const meaning = screen.getByAltText('fixture-meaning')
  expect(cue.closest('.memory-speed__pair')).toHaveStyle({ visibility: 'hidden' })
  fireEvent.load(meaning)
  act(() => vi.advanceTimersByTime(2000))
  expect(action).not.toHaveBeenCalled()
  expect(cue.closest('.memory-speed__pair')).toHaveStyle({ visibility: 'hidden' })
  fireEvent.load(cue)
  expect(cue.closest('.memory-speed__pair')).not.toHaveStyle({ visibility: 'hidden' })
  act(() => vi.advanceTimersByTime(2000))
  expect(action).toHaveBeenCalledExactlyOnceWith({ type: 'exposed', itemId: base.itemId, observedMs: expect.any(Number) })
})

it('restores the server-saved cancellation selection when the current step mounts again', () => {
  const action = vi.fn()
  const view = { ...base, timing: { ...timing, fixedDurationMs: 60_000 }, taskId: 'T21', mode: 'touch-cancellation',
    stage: 'respond', kind: 'cancellation', columns: 2, cells: ['1', '2', '3', '4'], targets: ['1'] } satisfies MemorySpeedStepView
  render(<MemorySpeedStep view={view} checkpointKey="restored" savedSelection={[2]} resolveAsset={resolveAsset} onAction={action} />)
  expect(screen.getByRole('button', { name: '第 3 格' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: '保存当前标记' }))
  expect(action).toHaveBeenCalledExactlyOnceWith({ type: 'response', itemId: base.itemId, response: { kind: 'cancellation', selected: [2] } })
})

it('hides the last visual stimulus and shows the mask while its exposure acknowledgement is pending', () => {
  vi.useFakeTimers()
  const action = vi.fn()
  const view = { ...base, timing: { ...timing, presentationMs: 750, maskMs: 500 }, taskId: 'T17', mode: 'symbol',
    stage: 'present', media: 'image', assetId: 'last-figure', maskAfterExposure: true } satisfies MemorySpeedStepView
  const { container } = render(<MemorySpeedStep view={view} checkpointKey="last-figure" onAction={action}
    resolveAsset={id => ({ kind: 'image', url: '/fixture/' + id })} />)
  const image = container.querySelector('img')!
  fireEvent.load(image)
  act(() => vi.advanceTimersByTime(750))
  expect(action).toHaveBeenCalledExactlyOnceWith({ type: 'exposed', itemId: base.itemId, observedMs: expect.any(Number) })
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('[data-pause="mask"]')).not.toBeNull()
})
