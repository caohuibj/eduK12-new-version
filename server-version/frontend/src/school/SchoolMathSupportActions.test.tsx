import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { SchoolApi } from './SchoolRecovery'
import { SchoolMathSupportActions } from './SchoolMathSupportActions'

it('adds and accepts a suggested action, then records a follow-up with zero tries', async () => {
  const card = {
    key: 'math_collect_example', version: '1.0.0', title: '收集一个学习例子', purpose: '先观察一个具体情境。',
    materials: ['一张纸'], steps: ['记录一个片段。'], adultScript: '请先听孩子说。',
    ageAdaptation: '可以画下来。', frequency: '一次', estimatedDuration: '3分钟', suggestedReviewDays: 14,
    evidenceToRecord: '一个具体例子', followupQuestions: ['哪一步有帮助？'], stopOrAdjust: '需要时暂停。',
  }
  const list = '/math-support/episodes/episode/actions'
  let actions: Array<Record<string, unknown>> = []
  const api = vi.fn(async (path: string, method?: string, payload?: any, _options?: { headers?: Record<string, string> }) => {
    if (path === list && !method) return { actions, episodeRevision: 3 }
    if (path === list && method === 'POST') actions = [{ id: 'action', status: 'PROPOSED', revision: 1, dueAt: payload.dueAt,
      card, canDecide: true, canRevise: true, canReview: true, followups: [] }]
    if (method === 'PATCH') actions = [{ ...actions[0], status: payload.status, revision: 2 }]
    if (path.endsWith('/followups')) actions = [{ ...actions[0], status: 'REVIEWED', revision: 3,
      followups: [{ ...payload, id: 'review', recordedAt: new Date().toISOString() }] }]
    return {}
  })
  render(<SchoolMathSupportActions api={api as unknown as SchoolApi} episodeId="episode" suggestions={[card]} evidenceRefs={[]} ownerRole="STUDENT" />)
  const schedule = screen.getByRole('button', { name: '设定回看时间' })
  await waitFor(() => expect(schedule).toBeEnabled())
  fireEvent.click(schedule)
  fireEvent.click(screen.getByRole('button', { name: '添加行动' }))
  fireEvent.click(await screen.findByRole('button', { name: '愿意尝试' }))
  fireEvent.click(await screen.findByRole('button', { name: '记录回看' }))
  fireEvent.change(screen.getByLabelText('遇到了哪些困难'), { target: { value: '这次还没安排时间。' } })
  fireEvent.change(screen.getByLabelText('接下来怎么做'), { target: { value: 'change' } })
  fireEvent.click(screen.getByRole('button', { name: '保存回看' }))
  expect(await screen.findByText('这次还没安排时间。')).toBeVisible()
  expect(screen.getByText(/尝试 0 次 · 调整做法/)).toBeVisible()
  expect(api).toHaveBeenCalledWith(list, 'POST', expect.objectContaining({ actionKey: card.key, ownerRole: 'STUDENT' }),
    { headers: { 'Idempotency-Key': expect.any(String), 'If-Match': '3' } })
  expect(api).toHaveBeenCalledWith('/math-support/actions/action/followups', 'POST',
    { doneCount: 0, whatHelped: '', whatWasHard: '这次还没安排时间。', nextChoice: 'change' },
    { headers: { 'Idempotency-Key': expect.any(String), 'If-Match': '2' } })
})
