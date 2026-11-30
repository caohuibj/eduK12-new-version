import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import SchoolReasoningReviews from './SchoolReasoningReviews'
import type { SchoolApi } from './SchoolRecovery'

const org = 'fixture-school'
const base = '/cognitive-ability/reasoning-reviews'
const review = {
  id: 'fixture-review', taskId: 'T01', kind: 'ADJUDICATION', submitted: false,
  artifactDigest: 'a'.repeat(64), rubricVersion: '1.0.0',
  prompt: '两个办法有什么共同点？', response: '〔已去标识〕都能帮助整理信息。',
  anchors: ['没有共同点', '说出具体共同点', '说出抽象共同点'],
}

describe('School language reasoning workbench', () => {
  it('locks an independently scored review using only the exact rubric and artifact hashes', async () => {
    const api = vi.fn(async (url: string, method?: string) => {
      if (method === 'PUT') return { accepted: true }
      if (url === base + '/fixture-review') return review
      return { mayAssign: false, hasMore: false, reviews: [review] }
    })
    render(<SchoolReasoningReviews api={api as unknown as SchoolApi} organizationId={org} />)
    fireEvent.click(screen.getByText('言语测验盲评'))
    fireEvent.click(screen.getByRole('button', { name: '查看评分任务' }))
    fireEvent.click(await screen.findByRole('button', { name: /独立裁决/ }))
    expect(await screen.findByText(review.response)).toBeInTheDocument()
    expect(screen.queryByText('分配言语答卷复核')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /2 分/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认并锁定评分' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith(base + '/fixture-review', 'PUT', {
      points: 2, artifactDigest: review.artifactDigest, rubricVersion: review.rubricVersion,
    }))
    expect(await screen.findByText('评分已锁定。')).toBeInTheDocument()
  })

  it('removes the loaded transcript when the server denies current review access', async () => {
    const api = vi.fn(async (url: string, method?: string) => {
      if (method === 'PUT') throw Object.assign(new Error('当前评分权限不可用。'), { status: 403 })
      if (url === base + '/fixture-review') return review
      return { mayAssign: false, hasMore: false, reviews: [review] }
    })
    render(<SchoolReasoningReviews api={api as unknown as SchoolApi} organizationId={org} />)
    fireEvent.click(screen.getByText('言语测验盲评'))
    fireEvent.click(screen.getByRole('button', { name: '查看评分任务' }))
    fireEvent.click(await screen.findByRole('button', { name: /独立裁决/ }))
    expect(await screen.findByText(review.response)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /2 分/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认并锁定评分' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('当前评分权限不可用。')
    expect(screen.queryByText(review.response)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看评分任务' })).toBeInTheDocument()
  })

  it('lets an authorized manager explicitly redact a transcript and assign distinct qualified raters', async () => {
    const response = '署名都能整理信息。'
    const candidate = {
      itemId: 'item-1', taskId: 'T01', prompt: '两个办法有什么共同点？', response,
      sourceArtifactHash: 'b'.repeat(64), assigned: false, ratersRequired: 3,
    }
    const api = vi.fn(async (url: string, method?: string) => {
      if (method === 'POST') return { reviewId: 'fixture-review' }
      if (url.includes('/candidates/attempt/item-1')) return candidate
      if (url.includes('/candidates/')) return [{ itemId: candidate.itemId, taskId: candidate.taskId, assigned: false }]
      if (url.includes('/raters')) return { hasMore: false, raters: [
        { userId: 'a', username: '评分一' }, { userId: 'b', username: '评分二' }, { userId: 'c', username: '裁决员' },
      ] }
      return { mayAssign: true, hasMore: false, reviews: [] }
    })
    render(<SchoolReasoningReviews api={api as unknown as SchoolApi} organizationId={org} />)
    fireEvent.click(screen.getByText('言语测验盲评'))
    fireEvent.click(screen.getByRole('button', { name: '查看评分任务' }))
    fireEvent.click(await screen.findByText('分配言语答卷复核'))
    fireEvent.change(screen.getByRole('textbox', { name: '已完成答卷编号' }), { target: { value: 'attempt' } })
    fireEvent.change(screen.getByRole('textbox', { name: '测验环节编号' }), { target: { value: 'cognitive:item' } })
    fireEvent.click(screen.getByRole('button', { name: '查找待复核作答' }))
    fireEvent.click(await screen.findByRole('button', { name: '概念概括第 1 题' }))
    const text = await screen.findByRole('textbox', { name: '选择需移除的个人信息' }) as HTMLTextAreaElement
    text.setSelectionRange(0, 2)
    fireEvent.click(screen.getByRole('button', { name: '遮盖选中文字' }))
    expect(screen.getByText('〔已去标识〕都能整理信息。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: /完成去标识/ }))
    fireEvent.click(screen.getByRole('button', { name: '查找评分员' }))
    await screen.findAllByRole('option', { name: '评分一' })
    fireEvent.change(screen.getByRole('combobox', { name: '第一评分员' }), { target: { value: 'a' } })
    fireEvent.change(screen.getByRole('combobox', { name: '第二评分员' }), { target: { value: 'b' } })
    fireEvent.change(screen.getByRole('combobox', { name: '独立裁决员' }), { target: { value: 'c' } })
    fireEvent.click(screen.getByRole('button', { name: '确认分派' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith(base, 'POST', {
      organizationId: org, attemptId: 'attempt', slotKey: 'cognitive:item', itemId: 'item-1',
      sourceArtifactHash: candidate.sourceArtifactHash, raters: ['a', 'b', 'c'], deidentified: true, redactions: [{ start: 0, end: 2 }],
    }))
    expect(await screen.findByText('已分配并锁定盲评材料。')).toBeInTheDocument()
  })
})
