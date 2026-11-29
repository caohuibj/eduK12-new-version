import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { StandardCatalogIndexRow } from '../../api/surveyStandard'
import ScaleCatalogWorkspace from './ScaleCatalogWorkspace'

const request = vi.hoisted(() => vi.fn())
vi.mock('../../api/surveyStandard', () => ({ standardRequest: request }))

function runtimeRow(n: number): StandardCatalogIndexRow {
  return {
    toolKey: 'cross-page-' + n, instrumentVersion: '1', title: '跨页题本 ' + n,
    governanceAvailable: true, identityConflict: false, sourceKind: 'DB_IMPORTED', sourceOnly: false,
    nativeStatus: 'PUBLISHED', nativeVisibility: 'HIDDEN', abbreviation: null, family: null,
    construct: null, locale: 'en', minAge: null, maxAge: null, minGrade: null, maxGrade: null,
    respondentTypes: [], legacySearchTerms: [],
    releases: [{ id: 'id-' + n, state: 'ONLINE', combinationHash: 'hash-' + n,
      entries: ['SCHOOL'], versions: { CONTENT: '1', PARAMETERS: '2', REPORT: '3' } }],
  }
}

afterEach(() => { cleanup(); request.mockReset() })

it('rechecks all filtered versions across pages, keeps the selection on return and fails closed on a read error', async () => {
  const rows = Array.from({length: 14}, (_, i) => runtimeRow(i))
  const reread = rows.slice(1).map(row => ({
    ...row, identityConflict: row.toolKey === 'cross-page-2',
    releases: [...row.releases, { ...row.releases[0], id: 'later-' + row.toolKey, entries: ['TRAINING'] }],
  }))
  const index = vi.fn().mockResolvedValueOnce({list: rows}).mockResolvedValueOnce({list: reread}).mockRejectedValueOnce(new Error('目录不可用'))
  request.mockImplementation((path: string) => path === '/catalog/classifications'
    ? Promise.resolve({schemaVersion: 1, assignments: []}) : index())
  render(<ScaleCatalogWorkspace active actorId="actor" onOpenGovernance={vi.fn()} />)
  const search = await screen.findByRole('searchbox', {name: '搜索量表'})
  fireEvent.change(search, {target: {value: 'cross-page'}})
  const preview = screen.getByRole('button', {name: '预览授权范围'})
  await waitFor(() => expect(preview).toBeEnabled())
  fireEvent.click(preview)
  const panel = await screen.findByRole('region', {name: '筛选结果授权预览'})
  await within(panel).findByLabelText('核对产品入口')
  expect(panel).toHaveTextContent('命中的 14 份题本版本')
  expect(panel).toHaveTextContent('有已准入组合 0 份')
  fireEvent.change(within(panel).getByLabelText('核对产品入口'), {target: {value: 'SCHOOL'}})
  expect(panel).toHaveTextContent('有已准入组合 12 份')
  fireEvent.click(within(panel).getByRole('button', {name: '下一页'}))
  expect(panel).toHaveTextContent('需先核对来源')
  expect(panel).toHaveTextContent('当前运行目录中未找到此题本版本')
  fireEvent.click(within(panel).getByRole('button', {name: '返回筛选结果'}))
  expect(search).toHaveValue('cross-page')
  fireEvent.click(screen.getByRole('button', {name: '预览授权范围'}))
  expect(await within(await screen.findByRole('region', {name: '筛选结果授权预览'})).findByRole('alert')).toHaveTextContent('目录不可用')
  expect(screen.queryByLabelText('核对产品入口')).not.toBeInTheDocument()
  expect(request.mock.calls).toEqual([['/catalog/classifications'], ['/catalog/index'], ['/catalog/index'], ['/catalog/index']])
})
