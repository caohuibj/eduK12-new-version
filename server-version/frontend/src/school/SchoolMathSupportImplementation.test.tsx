import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SchoolMathSupportImplementation } from './SchoolMathSupportImplementation'
import type { SchoolApi } from './SchoolRecovery'

it('requests a ZIP using the read revision and a private download ticket', async () => {
  const artifact = '/math-support/exports/file/download'
  const api = vi.fn(async (path: string) => {
    if (path.includes('/report?')) return { report: { revision: 7, delivery: {
      episodeStatus: 'FOLLOW_UP', band: 'K', materialForm: 'A', periodLabel: '试测一期', coverageIncomplete: false,
      assignments: [{ role: 'STUDENT', status: 'FINAL', coverage: [{ status: 'READY' }] }], statusExportAllowed: true,
    } } }
    if (path.endsWith('/export')) return { jobId: 'job', status: 'PROCESSING' }
    if (path.endsWith('/jobs/job')) return { jobId: 'job', status: 'READY', download: { token: 'receipt', path: '/api/campus' + artifact } }
    return new Blob(['zip'], { type: 'application/zip' })
  })
  const createObjectURL = vi.fn(() => 'blob:test-export')
  const originalCreate = URL.createObjectURL
  const originalRevoke = URL.revokeObjectURL
  URL.createObjectURL = createObjectURL
  URL.revokeObjectURL = vi.fn()
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  try {
    render(<SchoolMathSupportImplementation api={api as unknown as SchoolApi} episodeId="case" />)
    expect(await screen.findByText('学生作答')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '生成进度 ZIP' }))
    fireEvent.click(await screen.findByRole('button', { name: '下载进度 ZIP' }))
    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    const calls = api.mock.calls as unknown[][]
    expect(calls).toContainEqual(['/math-support/episodes/case/export', 'POST', { profile: 'STATUS_ONLY', sourceScope: [] },
      { headers: { 'Idempotency-Key': expect.any(String), 'If-Match': '7' } }])
    expect(calls).toContainEqual([artifact, 'GET', undefined,
      { responseType: 'blob', headers: { 'X-Export-Download-Token': 'receipt' } }])
  } finally {
    click.mockRestore()
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
  }
})
