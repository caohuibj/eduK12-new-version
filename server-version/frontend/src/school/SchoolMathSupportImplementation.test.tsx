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

it('lets the operator select only consented research materials in their own project', async () => {
  const option = { projectId: 'study', projectTitle: '合成数学项目', grantId: 'grant', profile: 'AUTHORIZED_RAW',
    sources: [{ title: '数与关系', scope: 'attempt:1:core' }, { title: '表征建模', scope: 'attempt:1:model' }] }
  const api = vi.fn(async (path: string) => {
    if (path.includes('/report?')) return { report: { revision: 7, delivery: {
      episodeStatus: 'REPORT_READY', band: 'K', materialForm: 'A', periodLabel: '试测一期',
      assignments: [], statusExportAllowed: true,
    } } }
    if (path.endsWith('/research-export-options')) return { options: [option] }
    if (path.endsWith('/export')) return { jobId: 'research', status: 'PROCESSING' }
    return { jobId: 'research', status: 'READY', profile: 'AUTHORIZED_RAW' }
  })
  render(<SchoolMathSupportImplementation api={api as unknown as SchoolApi} episodeId="case" />)
  fireEvent.click(await screen.findByRole('button', { name: '查看研究导出选项' }))
  fireEvent.change(await screen.findByRole('combobox', { name: '研究项目与资料类型' }), { target: { value: '0' } })
  expect(screen.getByRole('button', { name: '生成研究资料 ZIP' })).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: '数与关系' }))
  fireEvent.click(screen.getByRole('button', { name: '生成研究资料 ZIP' }))
  expect(await screen.findByRole('button', { name: '下载研究资料 ZIP' })).toBeVisible()
  expect(api).toHaveBeenCalledWith('/math-support/episodes/case/export', 'POST', {
    profile: 'AUTHORIZED_RAW', projectId: 'study', grantId: 'grant', sourceScope: ['attempt:1:core'],
  }, { headers: { 'Idempotency-Key': expect.any(String), 'If-Match': '7' } })
})
