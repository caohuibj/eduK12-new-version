import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SchoolDevelopmentRehearsal } from './SchoolDevelopmentRehearsal'
import type { SchoolApi } from './SchoolRecovery'

const plan = { planKey: 'G_D_MATH', version: '1.0.0', title: '数学专项', maturity: 'DRAFT_PILOT',
  band: ['G46', 'G79'], subjects: ['general'], roles: ['student', 'school_proctor'] }
const endpoint = '/runs/synthetic/student-development/rehearsal'

it('prepares a selected role slice, retries the same request after a lost response, and refreshes the draft', async () => {
  let attempts = 0
  const api = vi.fn(async (_path: string, method = 'GET', _body?: unknown) => {
    if (method === 'GET') return { plans: [plan, { ...plan, maturity: 'HOLD', title: '暂缓方案' }] }
    if (++attempts === 1) throw new Error('响应中断')
    return {}
  })
  const refresh = vi.fn().mockResolvedValue(undefined)
  const { rerender } = render(<SchoolDevelopmentRehearsal api={api as SchoolApi} endpoint={endpoint} expectedVersion={5} disabled={false} onPrepared={refresh}/>)
  expect(api).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '准备学生发展隔离演练' }))
  expect(await screen.findByRole('option', { name: '数学专项 · 1.0.0' })).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: /暂缓方案/ })).toBeNull()
  fireEvent.change(screen.getByLabelText('施测角色'), { target: { value: 'school_proctor' } })
  fireEvent.change(screen.getByLabelText('年段'), { target: { value: 'G79' } })
  fireEvent.change(screen.getByLabelText('演练学生的学校成员 ID'), { target: { value: 'synthetic-student' } })
  fireEvent.change(screen.getByLabelText('演练作答人的学校成员 ID'), { target: { value: 'synthetic-proctor' } })
  fireEvent.click(screen.getByRole('button', { name: '加入演练草稿' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('响应中断')
  rerender(<SchoolDevelopmentRehearsal api={api as SchoolApi} endpoint={endpoint} expectedVersion={6} disabled={false} onPrepared={refresh}/>)
  fireEvent.click(screen.getByRole('button', { name: '加入演练草稿' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  const [, first, retry] = api.mock.calls
  expect(first).toEqual([endpoint, 'POST', {
    expectedVersion: 5, requestId: expect.any(String), selection: { planKey: plan.planKey, version: plan.version, role: 'school_proctor',
      subject: 'general', band: 'G79' }, subjectMembershipId: 'synthetic-student', respondentMembershipId: 'synthetic-proctor',
  }])
  expect(retry).toEqual([endpoint, 'POST', { ...(first[2] as object), expectedVersion: 6 }])
  expect(await screen.findByRole('status')).toHaveTextContent('已加入本批次草稿')
})
