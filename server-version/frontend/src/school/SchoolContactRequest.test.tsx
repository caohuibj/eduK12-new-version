import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SchoolContactRequest } from './SchoolContactRequest'

const contact = { delivered: false, withdrawalRequested: false, canWithdraw: false,
  contactChannel: '校内合成渠道', emergencyChannel: '合成紧急渠道' }
describe('explicit School support contact', () => {
  it('requires an explicit send, never claims a failed request was delivered, and reuses the attempt receipt key', async () => {
    const read = vi.fn(async () => contact)
    const send = vi.fn().mockRejectedValueOnce(new Error('synthetic offline')).mockResolvedValueOnce({ ...contact, delivered: true })
    const base = { attemptId: 'synthetic-attempt', read, send, withdraw: vi.fn() }
    const view = render(<SchoolContactRequest {...base} optedIn={false} />)
    const sendButton = screen.getByRole('button', { name: '发送联系请求' })
    expect(sendButton).toBeDisabled()
    view.rerender(<SchoolContactRequest {...base} optedIn />)
    expect(send).not.toHaveBeenCalled()
    fireEvent.click(sendButton)
    expect(await screen.findByRole('alert')).toHaveTextContent('尚未送达')
    expect(screen.queryByText(/已记录你的联系意愿/)).toBeNull()
    fireEvent.click(sendButton)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已记录你的联系意愿'))
    expect(send.mock.calls).toEqual([
      ['synthetic-attempt', 'student-contact:synthetic-attempt'], ['synthetic-attempt', 'student-contact:synthetic-attempt'],
    ])
  })
  it('only acknowledges a cancellation after the server records it', async () => {
    const read = async () => ({ ...contact, delivered: true, canWithdraw: true })
    const withdraw = vi.fn().mockRejectedValueOnce(new Error('synthetic offline'))
      .mockResolvedValueOnce({ ...contact, delivered: true, withdrawalRequested: true })
    render(<SchoolContactRequest attemptId="synthetic" optedIn={false} read={read} send={vi.fn()} withdraw={withdraw} />)
    const cancel = await screen.findByRole('button', { name: '申请取消后续联系' })
    fireEvent.click(cancel)
    expect(await screen.findByRole('alert')).toHaveTextContent('尚未确认取消申请')
    fireEvent.click(cancel)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('取消申请已送达'))
    expect(screen.queryByRole('button', { name: '申请取消后续联系' })).toBeNull()
    expect(withdraw.mock.calls).toEqual([
      ['synthetic', 'student-contact-withdrawal:synthetic'], ['synthetic', 'student-contact-withdrawal:synthetic'],
    ])
  })
})
