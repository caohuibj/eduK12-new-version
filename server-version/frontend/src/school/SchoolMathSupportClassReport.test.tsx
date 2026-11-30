import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SchoolMathSupportClassReport, SchoolMathSupportClassSharing } from './SchoolMathSupportClassReport'
import type { SchoolApi } from './SchoolRecovery'

it('keeps class report filters explicit and shows no numeric card for a withheld result', async () => {
  const api = vi.fn(async (path: string) => {
    if (path.includes('/report-options')) return { className: '向日葵班', options: [
      { toolIdentity: 'first', label: '数与关系', materialBand: 'K', form: 'A', inputMode: 'SELF', neutralReadAloud: false },
      { toolIdentity: 'second', label: '数与关系', materialBand: 'K', form: 'B', inputMode: 'SELF', neutralReadAloud: true },
    ] }
    return { status: 'SUPPRESSED', message: '当前条件下暂不展示班级汇总。' }
  })
  render(<SchoolMathSupportClassReport api={api as unknown as SchoolApi} classId="room" band="K" bandNames={{ K: '学前' }}
    period={{ from: '2026-11-01', to: '2026-11-30' }} />)
  expect(await screen.findByRole('heading', { name: '向日葵班' })).toBeVisible()
  const tool = screen.getByLabelText('任务与卷别')
  expect(screen.getByRole('option', { name: '数与关系 · A 卷' })).toBeVisible()
  fireEvent.change(tool, { target: { value: 'first' } })
  fireEvent.change(screen.getByLabelText('题面朗读'), { target: { value: 'true' } })
  expect(tool).toHaveValue('')
  fireEvent.change(tool, { target: { value: 'second' } })
  fireEvent.click(screen.getByRole('button', { name: '查看汇总' }))
  expect(await screen.findByText('当前条件下暂不展示班级汇总。')).toBeVisible()
  expect(screen.queryByRole('meter')).not.toBeInTheDocument()
  expect(api).toHaveBeenLastCalledWith('/math-support/classes/room/report?band=K&toolIdentity=second&dateWindow=2026-11-01%2F2026-11-30')
})

it('allows an authorized participant to withdraw and grant classroom summary permission again', async () => {
  let allowed = false
  const keys: string[] = []
  const api = vi.fn(async (_path: string, method?: string, body?: { allowed: boolean }, options?: { headers?: Record<string, string> }) => {
    if (method === 'POST') {
      allowed = Boolean(body?.allowed)
      keys.push(options?.headers?.['Idempotency-Key'] ?? '')
    }
    return { allowed, text: '本班只显示达到人数门槛的汇总。', disclosureHash: 'a'.repeat(64) }
  })
  render(<SchoolMathSupportClassSharing api={api as unknown as SchoolApi} episodeId="episode" />)
  fireEvent.click(await screen.findByRole('button', { name: '同意纳入班级汇总' }))
  const revoke = await screen.findByRole('button', { name: '撤回授权' })
  await waitFor(() => expect(revoke).toBeEnabled())
  fireEvent.click(revoke)
  const allow = await screen.findByRole('button', { name: '同意纳入班级汇总' })
  await waitFor(() => expect(allow).toBeEnabled())
  fireEvent.click(allow)
  expect(await screen.findByText('已同意纳入班级汇总')).toBeVisible()
  expect(new Set(keys).size).toBe(3)
})
