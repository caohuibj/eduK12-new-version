import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import SchoolMathSupport from './SchoolMathSupport'
import type { SchoolApi } from './SchoolRecovery'

const notice = {
  title: '数学学习支持', detail: '记录这次作答。', sourceAccess: '本人可查看获准的记录。',
  retentionDays: 30, retentionNotice: '用于本次学习支持。', disclosureHash: 'f'.repeat(64),
}

describe('School math support workspace', () => {
  it('keeps the participation receipt separate from guardian approval and retries with the same key', async () => {
    let accepted = false
    const writes: string[] = []
    const api = vi.fn(async (path: string, _method?: string, _payload?: unknown, options?: { headers?: Record<string, string> }) => {
      if (path.endsWith('/my-work')) return { guardianCases: [], assignments: [
        { id: 'work', episodeId: 'episode', role: 'STUDENT', status: 'INVITED', band: 'K' },
      ] }
      if (path.endsWith('/consent')) {
        writes.push(options?.headers?.['Idempotency-Key'] ?? '')
        if (writes.length === 1) throw new Error('网络未连通')
        accepted = true
        return { accepted }
      }
      return { id: 'work', episodeId: 'episode', role: 'STUDENT', status: 'INVITED',
        attemptId: null, notice, consentAccepted: accepted, waitingForGuardian: true }
    })
    render(<SchoolMathSupport api={api as unknown as SchoolApi} />)
    fireEvent.click(await screen.findByRole('button', { name: '查看任务' }))
    expect(await screen.findByText('等待监护人确认参与说明。')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '我已阅读，同意参加' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('网络未连通')
    fireEvent.click(screen.getByRole('button', { name: '我已阅读，同意参加' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: '我已阅读，同意参加' })).not.toBeInTheDocument())
    expect(writes[0]).toBeTruthy()
    expect(writes).toEqual([writes[0], writes[0]])
    expect(screen.queryByRole('button', { name: '开始作答' })).not.toBeInTheDocument()
  })

  it('opens the student report from a completed task', async () => {
    const api = vi.fn(async (path: string) => {
      if (path.endsWith('/my-work')) return { guardianCases: [], assignments: [
        { id: 'finished', episodeId: 'episode', role: 'STUDENT', status: 'FINAL', band: 'K' },
      ] }
      if (path.includes('/report?')) return { status: 'READY', report: { title: '我的数学学习记录', revision: 1,
        cards: [{ type: 'task', text: '有效作答 8/8 道，答对 6 道。' }] } }
      return { id: 'finished', episodeId: 'episode', role: 'STUDENT', status: 'FINAL', notice }
    })
    render(<SchoolMathSupport api={api as unknown as SchoolApi} />)
    fireEvent.click(await screen.findByRole('button', { name: '查看记录' }))
    expect(await screen.findByRole('heading', { name: '我的数学学习记录' })).toBeVisible()
    expect(screen.getByText('有效作答 8/8 道，答对 6 道。')).toBeVisible()
    expect(api).toHaveBeenCalledWith('/math-support/episodes/episode/report?audience=STUDENT')
  })

  it('lets a guardian authorize and withdraw a single report sharing scope from their task list', async () => {
    const option = { kind: 'STUDENT_TASKS', recipientRole: 'PARENT', recipientLabel: '合成照料者',
      sourceAssignmentId: 'student-task', recipientAssignmentId: 'parent-task',
      disclosureHash: notice.disclosureHash, text: '仅分享这次数学任务的记录。', allowed: false, approvalNeeded: true }
    const api = vi.fn(async (path: string, method?: string, body?: unknown) => {
      if (path.endsWith('/my-work')) return { assignments: [], guardianCases: [
        { episodeId: 'episode', studentName: '合成学生', band: 'K', accepted: true },
      ] }
      if (path.endsWith('/research-consent')) return { options: [] }
      if (method === 'POST') return { allowed: (body as { allowed: boolean }).allowed }
      return { options: [option] }
    })
    render(<SchoolMathSupport api={api as unknown as SchoolApi} />)
    fireEvent.click(await screen.findByRole('button', { name: '管理报告分享授权' }))
    expect(await screen.findByText('学生和具有当前关系的监护人分别同意后生效。')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '同意这项分享' }))
    expect(await screen.findByRole('button', { name: '撤回我的同意' })).toBeVisible()
    expect(api).toHaveBeenCalledWith('/math-support/episodes/episode/report-sharing', 'POST',
      { kind: 'STUDENT_TASKS', sourceAssignmentId: 'student-task', recipientAssignmentId: 'parent-task',
        disclosureHash: notice.disclosureHash, allowed: true },
      { headers: { 'Idempotency-Key': expect.any(String) } })
    fireEvent.click(screen.getByRole('button', { name: '撤回我的同意' }))
    expect(await screen.findByRole('button', { name: '同意这项分享' })).toBeVisible()
  })

  it('opens classroom self-assessment through its own assignment and report', async () => {
    const assignments = [
      { id: 'classroom', classContextId: 'classroom', role: 'TEACHER_CLASS', status: 'FINAL', band: 'K', subjectLabel: '向日葵班' },
      { id: 'case', episodeId: 'episode', role: 'TEACHER_OBSERVER', status: 'INVITED', band: 'K', subjectLabel: '合成学生' },
    ]
    const api = vi.fn(async (path: string) => {
      if (path.endsWith('/my-work')) return { guardianCases: [], assignments }
      if (path.endsWith('/report')) return { status: 'READY', report: { title: '我的课堂数学支持记录', revision: 1,
        cards: [{ type: 'scope', text: '本次没有相应的教学机会。' }] } }
      return { ...assignments[0], notice }
    })
    render(<SchoolMathSupport api={api as unknown as SchoolApi} />)
    expect(await screen.findByText('向日葵班 · 学前 · 已完成')).toBeVisible()
    expect(screen.getByText('合成学生 · 学前 · 待参加')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '查看记录' }))
    expect(await screen.findByRole('heading', { name: '我的课堂数学支持记录' })).toBeVisible()
    expect(api.mock.calls.flat()).toEqual([
      '/math-support/my-work', '/math-support/class-contexts/classroom', '/math-support/class-contexts/classroom/report',
    ])
  })
})
