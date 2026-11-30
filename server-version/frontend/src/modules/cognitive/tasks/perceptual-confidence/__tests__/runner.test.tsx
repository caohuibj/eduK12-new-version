import React, { useState } from 'react'
import { createHash } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfidenceTask } from '../ConfidenceTask'
import { ConfidenceItem, type RecordRow } from '../ConfidenceItem'
import { drawPatch } from '../stimulus'
import { formalItems } from '../protocol'

const item = { target: 'right', strength: 10, stimulusId: 'pc-known-frame' } as const
const context = { sessionId: 'pc-test', testType: 'perceptual-confidence', engineVersion: '1.0.0', scoringVersion: '1.0.0',
  configVersion: '1.0.0', attemptNo: 1, config: { totalTrials: 12 }, randomSeed: 'pc-ui' }
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
async function tick(ms: number) { await act(async () => { vi.advanceTimersByTime(ms) }) }
async function present(practice: boolean) { await tick(1000); await tick(practice ? 560 : 260) }
function key(code: string, repeat = false) {
  fireEvent.keyDown(window, { code, repeat })
  fireEvent.keyUp(window, { code })
}
function host({ save, finish }: { save: (row: RecordRow) => Promise<boolean>; finish: () => Promise<void> }) {
  function Host() {
    const [index, setIndex] = useState(0)
    return <ConfidenceTask taskContext={context} trialIndex={index} onTrialComplete={async raw => {
      const ok = await save(raw as RecordRow)
      if (ok) setIndex(v => v + 1)
      return ok
    }} onTaskComplete={finish} />
  }
  return render(<Host />)
}
async function practice(correct = true) {
  click('开始练习')
  for (const [i, side] of ['右边','左边','左边','右边'].entries()) {
    await present(true)
    click(correct ? side : side === '左边' ? '右边' : '左边')
    expect(screen.queryByText('练习反馈')).toBeNull()
    click('1 · 猜的')
    if (i < 3) click('下一道练习')
  }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 360, 128))
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
    createImageData: () => ({ data: new Uint8ClampedArray(128 * 128 * 4) }), putImageData() {},
  }) as unknown as CanvasRenderingContext2D)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('知觉判断与信心，实际任务入口', () => {
  it('matches both independently pinned historical pixel digests and balances each frozen block', () => {
    expect(createHash('sha256').update(drawPatch(item, 'left')).digest('hex')).toBe('9d5139ac496670643eae304e43cad47e3b00ba7cfff7daaf0b9bc97179202739')
    expect(createHash('sha256').update(drawPatch(item, 'right')).digest('hex')).toBe('ec7a2d8a0c793f0fdf96209ffaae740639b547bdf5867d30456e079316d750e3')
    for (const total of [12,60,300]) {
      const items = formalItems('balance', total)
      expect(items).toHaveLength(total)
      expect(new Set(items.map(x => x.stimulusId)).size).toBe(total)
      expect(items).toEqual(formalItems('balance', total))
      expect(items).not.toEqual(formalItems('another', total))
      const block = Math.min(60,total)
      for (let start = 0; start < total; start += block) for (const side of ['left','right']) for (const strength of [4,10,20]) {
        expect(items.slice(start, start + block).filter(x => x.target === side && x.strength === strength)).toHaveLength(block / 6)
      }
    }
  })
  it('keeps practice local, reuses a failed payload, completes actual two-stage items and hands FINAL off once', async () => {
    const save = vi.fn<(row: RecordRow) => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true)
    const finish = vi.fn(async () => {})
    host({ save, finish })
    await practice()
    expect(save).not.toHaveBeenCalled()
    click('开始正式测验')
    for (let i = 0; i < 12; i++) {
      if (i) await tick(1000)
      await present(false)
      key('ArrowLeft')
      expect(save).toHaveBeenCalledTimes(i ? i + 1 : 0)
      key('Digit2')
      await act(async () => {})
      if (!i) {
        const original = structuredClone(save.mock.calls[0][0])
        click('重试保存')
        await act(async () => {})
        expect(save.mock.calls[1][0]).toEqual(original)
        expect(original).toMatchObject({ choice: 'left', confidence: 2, exposureMs: 208, interrupted: false,
          choiceInput: 'keyboard', confidenceInput: 'keyboard', stimulusId: formalItems(context.randomSeed, 12)[0].stimulusId })
      }
    }
    expect(save).toHaveBeenCalledTimes(13)
    expect(finish).toHaveBeenCalledTimes(1)
  })
  it('requires practice mastery and returns to the illustrated instructions after an all-wrong group', async () => {
    const save = vi.fn(async () => true)
    host({ save, finish: vi.fn() })
    await practice(false)
    expect(screen.queryByText('开始正式测验')).toBeNull()
    click('重新看说明')
    expect(screen.getByRole('region', { name: '条纹示例' })).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })
  it('does not accept a held, repeated, out-of-order, or non-keyboard activation in a keyboard-only session', async () => {
    const save = vi.fn()
    render(<ConfidenceItem item={item} practice={false} keyboardOnly onDone={save} />)
    fireEvent.keyDown(window, { code: 'ArrowLeft' })
    await present(false)
    fireEvent.keyUp(window, { code: 'ArrowLeft' })
    click('右边'); key('Digit4'); key('ArrowLeft', true)
    expect(screen.getByText('哪一边有竖条纹？')).toBeTruthy()
    key('ArrowLeft')
    click('4 · 很确定')
    await tick(30000)
    expect(save).not.toHaveBeenCalled()
    fireEvent.blur(window)
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0]).toMatchObject({ interrupted: true, choice: 'left', confidence: null, confidenceMs: null, choiceInput: 'keyboard' })
  })
  it('records each kind of explicit skip and recovers a previously unseen item after canvas drawing fails', async () => {
    const save = vi.fn()
    for (const pickSide of [false, true]) {
      const view = render(<ConfidenceItem item={item} practice={false} keyboardOnly={false} onDone={save} />)
      await present(false)
      if (pickSide) click('右边')
      click(pickSide ? '跳过信心' : '跳过本题')
      expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ choice: pickSide ? 'right' : null, confidence: null, interrupted: false }))
      view.unmount()
    }
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    render(<ConfidenceItem item={item} practice={false} keyboardOnly={false} onDone={save} />)
    await present(false)
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '左边' })).toBeNull()
    expect(save).toHaveBeenCalledTimes(2)
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({
      createImageData: () => ({ data: new Uint8ClampedArray(128 * 128 * 4) }), putImageData() {},
    } as unknown as CanvasRenderingContext2D)
    click('重新检查显示')
    await present(false)
    click('右边'); click('3 · 比较确定')
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ stimulusId: item.stimulusId, choice: 'right', confidence: 3, interrupted: false }))
  })
  it('reserves an unseen narrow-screen item and never replays a formal item that was already visible', async () => {
    const save = vi.fn(async () => true)
    host({ save, finish: vi.fn() })
    await practice()
    click('开始正式测验')
    const width = vi.mocked(HTMLElement.prototype.getBoundingClientRect)
    width.mockReturnValue(new DOMRect(0, 0, 260, 128))
    await present(false)
    expect(screen.getByRole('alert')).toHaveTextContent('尚未显示')
    expect(save).not.toHaveBeenCalled()
    width.mockReturnValue(new DOMRect(0, 0, 360, 128))
    click('重新检查显示')
    await tick(1000)
    expect(screen.getByRole('img', { name: '左右各一块灰色图案' })).toBeTruthy()
    // The field itself can retain its width while a clipping ancestor/viewport hides the second patch.
    const oldWidth = window.innerWidth
    vi.stubGlobal('innerWidth', 260)
    width.mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'CANVAS' ? new DOMRect(this.previousElementSibling ? 152 : 0, 0, 128, 128) : new DOMRect(0, 0, 280, 128)
    })
    await act(async () => { fireEvent.resize(window) })
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0]).toEqual([expect.objectContaining({ stimulusId: formalItems(context.randomSeed, 12)[0].stimulusId, interrupted: true, choice: null, confidence: null })])
    vi.stubGlobal('innerWidth', oldWidth)
    width.mockReturnValue(new DOMRect(0, 0, 360, 128))
    click('继续测验')
    await present(false); click('左边'); click('1 · 猜的')
    await act(async () => {})
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]).toEqual([expect.objectContaining({ stimulusId: formalItems(context.randomSeed, 12)[1].stimulusId, interrupted: false })])
  })
})
