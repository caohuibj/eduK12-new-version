import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SurveyCognitiveDeviceGate } from './SurveyCognitiveDeviceGate'

afterEach(() => vi.unstubAllGlobals())

function verifyKeyboard() {
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.keyDown(screen.getByRole('textbox', { name: '键盘检查' }), { key: 'Enter' })
}

describe('Survey cognitive device admission', () => {
  it('admits a server-controlled task with browser storage unavailable after device checks', () => {
    vi.stubGlobal('indexedDB', undefined)
    const onReady = vi.fn()
    render(<SurveyCognitiveDeviceGate serverControlled onReady={onReady} />)
    const enter = screen.getByRole('button', { name: '检查设备并进入认知任务' })
    expect(enter).toBeDisabled()
    verifyKeyboard()
    fireEvent.click(enter)
    expect(onReady).toHaveBeenCalledOnce()
    expect(screen.getByText(/作答进度由服务器保存/)).toBeInTheDocument()
    expect(screen.queryByText(/任务试次只暂存本机/)).toBeNull()
  })

  it('still requires browser storage for the legacy runner', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const onReady = vi.fn()
    render(<SurveyCognitiveDeviceGate onReady={onReady} />)
    verifyKeyboard()
    fireEvent.click(screen.getByRole('button', { name: '检查暂存并进入认知任务' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('浏览器未提供本机暂存能力')
    expect(onReady).not.toHaveBeenCalled()
  })
})
